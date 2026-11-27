//! Las salidas y una layer-surface por salida animada, en la capa `background`: creada después
//! de la de awww, queda encima de ella y debajo de todo lo demás. Sin entrada (región vacía) y
//! con zona exclusiva -1 (cubre la salida entera ignorando la barra).
//!
//! El tamaño FÍSICO sale del configure (lógico) por la escala fraccional (n/120); el viewport lo
//! devuelve al lógico. Sin `wp_fractional_scale` se pinta a tamaño lógico.

use crate::fallo::Fallo;
use std::os::fd::AsRawFd;
use wayland_client::{
    delegate_noop,
    globals::{registry_queue_init, GlobalListContents},
    protocol::{wl_callback, wl_compositor, wl_output, wl_region, wl_registry, wl_surface},
    Connection, Dispatch, EventQueue, QueueHandle,
};
use wayland_protocols::wp::fractional_scale::v1::client::{
    wp_fractional_scale_manager_v1::WpFractionalScaleManagerV1,
    wp_fractional_scale_v1::{self, WpFractionalScaleV1},
};
use wayland_protocols::wp::viewporter::client::{wp_viewport::WpViewport, wp_viewporter::WpViewporter};
use wayland_protocols_wlr::layer_shell::v1::client::{
    zwlr_layer_shell_v1::{Layer, ZwlrLayerShellV1},
    zwlr_layer_surface_v1::{self, Anchor, KeyboardInteractivity, ZwlrLayerSurfaceV1},
};

const ESPACIO: &str = "gigishell-transicion-fondo";

pub struct Superficie {
    pub wl_surface: wl_surface::WlSurface,
    _capa: ZwlrLayerSurfaceV1,
    viewport: Option<WpViewport>,
    _fraccion: Option<WpFractionalScaleV1>,
    pub configurada: bool,
    pub logico: (u32, u32),
    pub escala120: u32,
    pub frame_pendiente: bool,
    pub cerrada: bool,
}

pub struct Salida {
    pub nombre: Option<String>,
    wl_output: wl_output::WlOutput,
    pub superficie: Option<Superficie>,
}

pub struct Estado {
    pub salidas: Vec<Salida>,
}

pub struct Wayland {
    pub conn: Connection,
    pub cola: EventQueue<Estado>,
    pub qh: QueueHandle<Estado>,
    pub estado: Estado,
    compositor: wl_compositor::WlCompositor,
    capas: ZwlrLayerShellV1,
    viewporter: Option<WpViewporter>,
    fracciones: Option<WpFractionalScaleManagerV1>,
}

fn error_wl(e: impl std::fmt::Display) -> Fallo {
    Fallo::Error(format!("wayland: {e}"))
}

impl Wayland {
    pub fn conectar() -> Result<Wayland, Fallo> {
        let conn = Connection::connect_to_env().map_err(|e| Fallo::Error(format!("sin compositor: {e}")))?;
        let (globales, cola) = registry_queue_init::<Estado>(&conn).map_err(error_wl)?;
        let qh = cola.handle();
        let compositor = globales
            .bind::<wl_compositor::WlCompositor, _, _>(&qh, 4..=6, ())
            .map_err(|_| Fallo::SinSoporte("sin wl_compositor v4".into()))?;
        let capas = globales
            .bind::<ZwlrLayerShellV1, _, _>(&qh, 1..=4, ())
            .map_err(|_| Fallo::SinSoporte("el compositor no ofrece zwlr_layer_shell_v1".into()))?;
        let viewporter = globales.bind::<WpViewporter, _, _>(&qh, 1..=1, ()).ok();
        let fracciones = viewporter
            .as_ref()
            .and_then(|_| globales.bind::<WpFractionalScaleManagerV1, _, _>(&qh, 1..=1, ()).ok());
        let mut salidas = Vec::new();
        for g in globales.contents().clone_list() {
            if g.interface == "wl_output" && g.version >= 4 {
                let wl_output = globales.registry().bind::<wl_output::WlOutput, _, _>(g.name, 4, &qh, salidas.len());
                salidas.push(Salida { nombre: None, wl_output, superficie: None });
            }
        }
        let mut w = Wayland { conn, cola, qh, estado: Estado { salidas }, compositor, capas, viewporter, fracciones };
        w.cola.roundtrip(&mut w.estado).map_err(error_wl)?;
        Ok(w)
    }

    /// Crea las superficies (sin búfer: invisibles) y espera a sus configure y a su escala.
    pub fn crear_superficies(&mut self, indices: &[usize]) -> Result<(), Fallo> {
        for &i in indices {
            let wl_surface = self.compositor.create_surface(&self.qh, ());
            let region = self.compositor.create_region(&self.qh, ());
            wl_surface.set_input_region(Some(&region));
            region.destroy();
            let capa = self.capas.get_layer_surface(
                &wl_surface,
                Some(&self.estado.salidas[i].wl_output),
                Layer::Background,
                ESPACIO.into(),
                &self.qh,
                i,
            );
            capa.set_anchor(Anchor::Top | Anchor::Bottom | Anchor::Left | Anchor::Right);
            capa.set_exclusive_zone(-1);
            capa.set_keyboard_interactivity(KeyboardInteractivity::None);
            let viewport = self.viewporter.as_ref().map(|v| v.get_viewport(&wl_surface, &self.qh, ()));
            let fraccion = self.fracciones.as_ref().map(|f| f.get_fractional_scale(&wl_surface, &self.qh, i));
            wl_surface.commit();
            self.estado.salidas[i].superficie = Some(Superficie {
                wl_surface,
                _capa: capa,
                viewport,
                _fraccion: fraccion,
                configurada: false,
                logico: (0, 0),
                escala120: 120,
                frame_pendiente: false,
                cerrada: false,
            });
        }
        // El configure llega en el primer roundtrip; la escala preferida, como mucho, en el siguiente.
        for _ in 0..3 {
            self.cola.roundtrip(&mut self.estado).map_err(error_wl)?;
        }
        let todas = indices.iter().all(|&i| {
            self.estado.salidas[i].superficie.as_ref().is_some_and(|s| s.configurada && !s.cerrada && s.logico.0 > 0)
        });
        if todas { Ok(()) } else { Err(Fallo::Error("la layer-surface no recibió configure".into())) }
    }

    pub fn superficie(&self, i: usize) -> &Superficie {
        self.estado.salidas[i].superficie.as_ref().expect("superficie creada")
    }

    pub fn tam_fisico(&self, i: usize) -> (u32, u32) {
        let s = self.superficie(i);
        let f = |v: u32| ((v as u64 * s.escala120 as u64 + 60) / 120).max(1) as u32;
        (f(s.logico.0), f(s.logico.1))
    }

    /// El búfer va a tamaño físico; el viewport lo presenta al lógico.
    pub fn aplicar_viewport(&self, i: usize) {
        let s = self.superficie(i);
        if let Some(v) = &s.viewport {
            v.set_destination(s.logico.0 as i32, s.logico.1 as i32);
        }
    }

    /// Pide el aviso del próximo fotograma. Va en el mismo commit que el swap de EGL.
    pub fn pedir_fotograma(&mut self, i: usize) {
        if let Some(s) = self.estado.salidas[i].superficie.as_mut() {
            s.wl_surface.frame(&self.qh, i);
            s.frame_pendiente = true;
        }
    }

    pub fn alguna_cerrada(&self) -> bool {
        self.estado.salidas.iter().filter_map(|s| s.superficie.as_ref()).any(|s| s.cerrada)
    }

    /// Despacha lo que haya y espera eventos como mucho `ms`. Un `WouldBlock` al leer no es un
    /// error (los eventos eran para objetos ya destruidos).
    pub fn esperar(&mut self, ms: i32) -> Result<(), Fallo> {
        self.cola.dispatch_pending(&mut self.estado).map_err(error_wl)?;
        self.conn.flush().map_err(error_wl)?;
        if let Some(guarda) = self.cola.prepare_read() {
            let mut pfd = libc::pollfd { fd: guarda.connection_fd().as_raw_fd(), events: libc::POLLIN, revents: 0 };
            let listo = unsafe { libc::poll(&mut pfd, 1, ms) };
            if listo > 0 {
                match guarda.read() {
                    Ok(_) => {}
                    Err(wayland_client::backend::WaylandError::Io(e)) if e.kind() == std::io::ErrorKind::WouldBlock => {}
                    Err(e) => return Err(error_wl(e)),
                }
            }
        }
        self.cola.dispatch_pending(&mut self.estado).map_err(error_wl)?;
        Ok(())
    }
}

impl Dispatch<wl_registry::WlRegistry, GlobalListContents> for Estado {
    fn event(_: &mut Self, _: &wl_registry::WlRegistry, _: wl_registry::Event, _: &GlobalListContents, _: &Connection, _: &QueueHandle<Self>) {}
}

impl Dispatch<wl_output::WlOutput, usize> for Estado {
    fn event(estado: &mut Self, _: &wl_output::WlOutput, evento: wl_output::Event, &i: &usize, _: &Connection, _: &QueueHandle<Self>) {
        if let wl_output::Event::Name { name } = evento {
            estado.salidas[i].nombre = Some(name);
        }
    }
}

impl Dispatch<ZwlrLayerSurfaceV1, usize> for Estado {
    fn event(estado: &mut Self, capa: &ZwlrLayerSurfaceV1, evento: zwlr_layer_surface_v1::Event, &i: &usize, _: &Connection, _: &QueueHandle<Self>) {
        let Some(s) = estado.salidas[i].superficie.as_mut() else { return };
        match evento {
            zwlr_layer_surface_v1::Event::Configure { serial, width, height } => {
                capa.ack_configure(serial);
                s.configurada = true;
                s.logico = (width, height);
            }
            zwlr_layer_surface_v1::Event::Closed => s.cerrada = true,
            _ => {}
        }
    }
}

impl Dispatch<WpFractionalScaleV1, usize> for Estado {
    fn event(estado: &mut Self, _: &WpFractionalScaleV1, evento: wp_fractional_scale_v1::Event, &i: &usize, _: &Connection, _: &QueueHandle<Self>) {
        if let wp_fractional_scale_v1::Event::PreferredScale { scale } = evento {
            if let Some(s) = estado.salidas[i].superficie.as_mut() {
                s.escala120 = scale.max(1);
            }
        }
    }
}

impl Dispatch<wl_callback::WlCallback, usize> for Estado {
    fn event(estado: &mut Self, _: &wl_callback::WlCallback, evento: wl_callback::Event, &i: &usize, _: &Connection, _: &QueueHandle<Self>) {
        if let wl_callback::Event::Done { .. } = evento {
            if let Some(s) = estado.salidas[i].superficie.as_mut() {
                s.frame_pendiente = false;
            }
        }
    }
}

delegate_noop!(Estado: ignore wl_compositor::WlCompositor);
delegate_noop!(Estado: ignore wl_surface::WlSurface);
delegate_noop!(Estado: ignore wl_region::WlRegion);
delegate_noop!(Estado: ignore ZwlrLayerShellV1);
delegate_noop!(Estado: ignore WpViewporter);
delegate_noop!(Estado: ignore WpViewport);
delegate_noop!(Estado: ignore WpFractionalScaleManagerV1);
