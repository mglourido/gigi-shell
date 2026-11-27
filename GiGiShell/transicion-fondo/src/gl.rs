//! EGL + GLES 3: un contexto para todas las salidas, una `wl_egl_window` y cuatro texturas por
//! salida. `swap_interval(0)`: el ritmo lo marcan los `wl_surface.frame` de main.rs; con 1, Mesa
//! bloquea el swap esperando un fotograma que no llega si la salida está tapada.

use crate::fallo::Fallo;
use crate::mapa::Mapa;
use glow::HasContext;
use image::RgbImage;
use khronos_egl as egl;
use std::ffi::c_void;
use std::sync::Arc;
use wayland_client::{protocol::wl_surface::WlSurface, Proxy};
use wayland_egl::WlEglSurface;

const VERT: &str = include_str!("pantalla.vert");
const FRAG: &str = include_str!("contagio.frag");
const GLOW: f32 = 0.9;

/// Las imágenes van en `Arc`: dos salidas del mismo tamaño que muestran lo mismo comparten el búfer
/// de CPU hasta que se sube a la GPU.
pub struct Carga {
    pub viejo: Arc<RgbImage>,
    pub nuevo: Arc<RgbImage>,
    pub mapa: Mapa,
}

pub struct Lienzo {
    _ventana: WlEglSurface,
    superficie: egl::Surface,
    ancho: i32,
    alto: i32,
    texturas: [glow::Texture; 4],
    celdas: (f32, f32),
}

struct Uniformes {
    celdas: Option<glow::UniformLocation>,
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
            celdas: gl.get_uniform_location(p, "celdas"),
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
        let (mw, mh) = (carga.mapa.ancho as i32, carga.mapa.alto as i32);
        let texturas = unsafe {
            [
                self.textura(glow::RGB8, ancho, alto, glow::RGB, glow::UNSIGNED_BYTE, carga.viejo.as_raw(), glow::LINEAR)?,
                self.textura(glow::RGB8, ancho, alto, glow::RGB, glow::UNSIGNED_BYTE, carga.nuevo.as_raw(), glow::LINEAR)?,
                self.textura(glow::R32F, mw, mh, glow::RED, glow::FLOAT, bytes(&carga.mapa.llegada), glow::NEAREST)?,
                self.textura(glow::R16F, mw, mh, glow::RED, glow::FLOAT, bytes(&carga.mapa.liso), glow::LINEAR)?,
            ]
        };
        Ok(Lienzo { _ventana: ventana, superficie, ancho, alto, texturas, celdas: (mw as f32, mh as f32) })
    }

    /// Dibuja y hace swap (que es el commit). El `frame` hay que pedirlo ANTES de llamar a esto.
    pub fn dibujar(&self, l: &Lienzo, t: f32, fade: f32, semilla: f32, brasa: [f32; 3]) -> Result<(), Fallo> {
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
            gl.uniform_2_f32(self.u.celdas.as_ref(), l.celdas.0, l.celdas.1);
            gl.uniform_1_f32(self.u.t.as_ref(), t);
            gl.uniform_1_f32(self.u.fade.as_ref(), fade);
            gl.uniform_1_f32(self.u.glow.as_ref(), GLOW);
            gl.uniform_1_f32(self.u.semilla.as_ref(), semilla);
            gl.uniform_3_f32(self.u.brasa.as_ref(), brasa[0], brasa[1], brasa[2]);
            gl.draw_arrays(glow::TRIANGLES, 0, 3);
        }
        self.egl.swap_buffers(self.display, l.superficie).map_err(|e| Fallo::Error(format!("eglSwapBuffers: {e}")))
    }
}
