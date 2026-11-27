//! EGL + GLES 3: un contexto para todas las salidas, una `wl_egl_window` y cuatro texturas por
//! salida. `swap_interval(0)`: el ritmo lo marcan los `wl_surface.frame` de main.rs; con 1, Mesa
//! bloquea el swap esperando un fotograma que no llega si la salida está tapada.

use crate::fallo::Fallo;
use crate::mapa::Mapa;
use crate::perfil::{self, MapasPerfil};
use glow::HasContext;
use image::RgbImage;
use khronos_egl as egl;
use std::ffi::c_void;
use std::sync::Arc;
use wayland_client::{protocol::wl_surface::WlSurface, Proxy};
use wayland_egl::WlEglSurface;

const VERT: &str = include_str!("pantalla.vert");
const FRAG: &str = include_str!("transicion.frag");
const GLOW: f32 = 0.9;

/// Las imágenes van en `Arc`: dos salidas del mismo tamaño que muestran lo mismo comparten el búfer
/// de CPU hasta que se sube a la GPU.
pub struct Carga {
    pub viejo: Arc<RgbImage>,
    pub nuevo: Arc<RgbImage>,
    pub mapas: Mapas,
}

pub enum Mapas {
    Contagio(Mapa),
    Perfil(Arc<MapasPerfil>),
}

/// Lo que es igual en todas las salidas de un cambio.
pub struct Colores {
    pub brasa: [f32; 3],
    pub tinta: [f32; 3],
}

pub struct Lienzo {
    _ventana: WlEglSurface,
    superficie: egl::Surface,
    ancho: i32,
    alto: i32,
    texturas: [glow::Texture; 4],
    modo: i32,
    tam_mapa: (f32, f32),
    recorte: [f32; 4],
}

struct Uniformes {
    modo: Option<glow::UniformLocation>,
    tam_mapa: Option<glow::UniformLocation>,
    pantalla: Option<glow::UniformLocation>,
    recorte: Option<glow::UniformLocation>,
    tinta: Option<glow::UniformLocation>,
    t: Option<glow::UniformLocation>,
    fade: Option<glow::UniformLocation>,
    glow: Option<glow::UniformLocation>,
    semilla: Option<glow::UniformLocation>,
    brasa: Option<glow::UniformLocation>,
}

pub struct Gl {
    egl: egl::Instance<egl::Static>,
    display: egl::Display,
    config: egl::Config,
    contexto: egl::Context,
    gl: glow::Context,
    programa: glow::Program,
    vao: glow::VertexArray,
    u: Uniformes,
}

fn sin_soporte(que: &str, e: impl std::fmt::Display) -> Fallo {
    Fallo::SinSoporte(format!("{que}: {e}"))
}

fn bytes(v: &[f32]) -> &[u8] {
    // f32 sin relleno ni restricciones de validez como bytes: siempre válido.
    unsafe { std::slice::from_raw_parts(v.as_ptr() as *const u8, std::mem::size_of_val(v)) }
}

impl Gl {
    pub fn nuevo(display_wl: *mut c_void) -> Result<Gl, Fallo> {
        let egl = egl::Instance::new(egl::Static);
        let display = unsafe { egl.get_display(display_wl) }.ok_or_else(|| Fallo::SinSoporte("eglGetDisplay".into()))?;
        egl.initialize(display).map_err(|e| sin_soporte("eglInitialize", e))?;
        egl.bind_api(egl::OPENGL_ES_API).map_err(|e| sin_soporte("eglBindAPI", e))?;
        let atributos = [
            egl::RED_SIZE, 8, egl::GREEN_SIZE, 8, egl::BLUE_SIZE, 8, egl::ALPHA_SIZE, 8,
            egl::SURFACE_TYPE, egl::WINDOW_BIT, egl::RENDERABLE_TYPE, egl::OPENGL_ES3_BIT, egl::NONE,
        ];
        let config = egl
            .choose_first_config(display, &atributos)
            .map_err(|e| sin_soporte("eglChooseConfig", e))?
            .ok_or_else(|| Fallo::SinSoporte("sin configuración EGL RGBA8 + GLES 3".into()))?;
        let contexto = egl
            .create_context(display, config, None, &[egl::CONTEXT_MAJOR_VERSION, 3, egl::NONE])
            .map_err(|e| sin_soporte("eglCreateContext", e))?;
        // Sin superficie (EGL_KHR_surfaceless_context, Mesa lo tiene): para compilar y subir
        // texturas antes de tener ventanas.
        egl.make_current(display, None, None, Some(contexto)).map_err(|e| sin_soporte("eglMakeCurrent", e))?;
        let gl = unsafe {
            glow::Context::from_loader_function(|s| {
                egl.get_proc_address(s).map_or(std::ptr::null(), |f| f as *const c_void)
            })
        };
        let (programa, vao, u) = unsafe { Self::programa(&gl)? };
        Ok(Gl { egl, display, config, contexto, gl, programa, vao, u })
    }

    unsafe fn programa(gl: &glow::Context) -> Result<(glow::Program, glow::VertexArray, Uniformes), Fallo> {
        let compilar = |tipo: u32, fuente: &str| -> Result<glow::Shader, Fallo> {
            let s = gl.create_shader(tipo).map_err(Fallo::Error)?;
            gl.shader_source(s, fuente);
            gl.compile_shader(s);
            if !gl.get_shader_compile_status(s) {
                return Err(Fallo::Error(format!("shader: {}", gl.get_shader_info_log(s))));
            }
            Ok(s)
        };
        let vs = compilar(glow::VERTEX_SHADER, VERT)?;
        let fs = compilar(glow::FRAGMENT_SHADER, FRAG)?;
        let p = gl.create_program().map_err(Fallo::Error)?;
        gl.attach_shader(p, vs);
        gl.attach_shader(p, fs);
        gl.link_program(p);
        if !gl.get_program_link_status(p) {
            return Err(Fallo::Error(format!("programa: {}", gl.get_program_info_log(p))));
        }
        gl.delete_shader(vs);
        gl.delete_shader(fs);
        gl.use_program(Some(p));
        for (i, nombre) in ["viejo", "nuevo", "mapa", "liso"].iter().enumerate() {
            gl.uniform_1_i32(gl.get_uniform_location(p, nombre).as_ref(), i as i32);
        }
        let u = Uniformes {
            modo: gl.get_uniform_location(p, "modo"),
            tam_mapa: gl.get_uniform_location(p, "tamMapa"),
            pantalla: gl.get_uniform_location(p, "pantalla"),
            recorte: gl.get_uniform_location(p, "recorte"),
            tinta: gl.get_uniform_location(p, "tinta"),
            t: gl.get_uniform_location(p, "t"),
            fade: gl.get_uniform_location(p, "fade"),
            glow: gl.get_uniform_location(p, "glow"),
            semilla: gl.get_uniform_location(p, "semilla"),
            brasa: gl.get_uniform_location(p, "brasa"),
        };
        let vao = gl.create_vertex_array().map_err(Fallo::Error)?;
        Ok((p, vao, u))
    }

    unsafe fn textura(&self, interna: u32, ancho: i32, alto: i32, formato: u32, tipo: u32, datos: &[u8], filtro: u32) -> Result<glow::Texture, Fallo> {
        let gl = &self.gl;
        let t = gl.create_texture().map_err(Fallo::Error)?;
        gl.bind_texture(glow::TEXTURE_2D, Some(t));
        gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_MIN_FILTER, filtro as i32);
        gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_MAG_FILTER, filtro as i32);
        gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_WRAP_S, glow::CLAMP_TO_EDGE as i32);
        gl.tex_parameter_i32(glow::TEXTURE_2D, glow::TEXTURE_WRAP_T, glow::CLAMP_TO_EDGE as i32);
        gl.pixel_store_i32(glow::UNPACK_ALIGNMENT, 1);
        gl.tex_image_2d(glow::TEXTURE_2D, 0, interna as i32, ancho, alto, 0, formato, tipo, glow::PixelUnpackData::Slice(Some(datos)));
        Ok(t)
    }

    /// La ventana EGL de una salida y sus cuatro texturas. Consume la carga: los búferes de CPU
    /// se sueltan al volver.
    pub fn lienzo(&self, wl_surface: &WlSurface, (ancho, alto): (u32, u32), carga: Carga) -> Result<Lienzo, Fallo> {
        let (ancho, alto) = (ancho as i32, alto as i32);
        let ventana = WlEglSurface::new(wl_surface.id(), ancho, alto).map_err(|e| Fallo::Error(format!("wl_egl_window: {e}")))?;
        let superficie = unsafe {
            self.egl.create_window_surface(self.display, self.config, ventana.ptr() as egl::NativeWindowType, None)
        }
        .map_err(|e| Fallo::Error(format!("eglCreateWindowSurface: {e}")))?;
        self.egl
            .make_current(self.display, Some(superficie), Some(superficie), Some(self.contexto))
            .map_err(|e| Fallo::Error(format!("eglMakeCurrent: {e}")))?;
        self.egl.swap_interval(self.display, 0).map_err(|e| Fallo::Error(format!("eglSwapInterval: {e}")))?;
        let rgb = |img: &RgbImage, filtro: u32| unsafe {
            self.textura(glow::RGB8, img.width() as i32, img.height() as i32, glow::RGB, glow::UNSIGNED_BYTE, img.as_raw(), filtro)
        };
        // `viejo` puede ser un píxel negro (arranque): se sube con su propio tamaño.
        let (viejo, nuevo) = (rgb(&carga.viejo, glow::LINEAR)?, rgb(&carga.nuevo, glow::LINEAR)?);
        let (texturas, modo, tam_mapa, recorte) = match &carga.mapas {
            Mapas::Contagio(m) => {
                let (mw, mh) = (m.ancho as i32, m.alto as i32);
                let t = unsafe {
                    [
                        viejo,
                        nuevo,
                        self.textura(glow::R32F, mw, mh, glow::RED, glow::FLOAT, bytes(&m.llegada), glow::NEAREST)?,
                        self.textura(glow::R16F, mw, mh, glow::RED, glow::FLOAT, bytes(&m.liso), glow::LINEAR)?,
                    ]
                };
                (t, 0, (mw as f32, mh as f32), [0.0, 0.0, 1.0, 1.0])
            }
            Mapas::Perfil(p) => {
                let (mw, mh) = p.campo.dimensions();
                let t = [viejo, nuevo, rgb(&p.campo, glow::LINEAR)?, rgb(&p.linea, glow::LINEAR)?];
                (t, 1, (mw as f32, mh as f32), perfil::recorte((mw, mh), (ancho as u32, alto as u32)))
            }
        };
        Ok(Lienzo { _ventana: ventana, superficie, ancho, alto, texturas, modo, tam_mapa, recorte })
    }

    /// Dibuja y hace swap (que es el commit). El `frame` hay que pedirlo ANTES de llamar a esto.
    pub fn dibujar(&self, l: &Lienzo, t: f32, fade: f32, semilla: f32, colores: &Colores) -> Result<(), Fallo> {
        self.egl
            .make_current(self.display, Some(l.superficie), Some(l.superficie), Some(self.contexto))
            .map_err(|e| Fallo::Error(format!("eglMakeCurrent: {e}")))?;
        unsafe {
            let gl = &self.gl;
            gl.viewport(0, 0, l.ancho, l.alto);
            gl.use_program(Some(self.programa));
            gl.bind_vertex_array(Some(self.vao));
            for (i, tex) in l.texturas.iter().enumerate() {
                gl.active_texture(glow::TEXTURE0 + i as u32);
                gl.bind_texture(glow::TEXTURE_2D, Some(*tex));
            }
            gl.uniform_1_i32(self.u.modo.as_ref(), l.modo);
            gl.uniform_2_f32(self.u.tam_mapa.as_ref(), l.tam_mapa.0, l.tam_mapa.1);
            gl.uniform_2_f32(self.u.pantalla.as_ref(), l.ancho as f32, l.alto as f32);
            let r = l.recorte;
            gl.uniform_4_f32(self.u.recorte.as_ref(), r[0], r[1], r[2], r[3]);
            let k = colores.tinta;
            gl.uniform_3_f32(self.u.tinta.as_ref(), k[0], k[1], k[2]);
            gl.uniform_1_f32(self.u.t.as_ref(), t);
            gl.uniform_1_f32(self.u.fade.as_ref(), fade);
            gl.uniform_1_f32(self.u.glow.as_ref(), GLOW);
            gl.uniform_1_f32(self.u.semilla.as_ref(), semilla);
            let b = colores.brasa;
            gl.uniform_3_f32(self.u.brasa.as_ref(), b[0], b[1], b[2]);
            gl.draw_arrays(glow::TRIANGLES, 0, 3);
        }
        self.egl.swap_buffers(self.display, l.superficie).map_err(|e| Fallo::Error(format!("eglSwapBuffers: {e}")))
    }
}
