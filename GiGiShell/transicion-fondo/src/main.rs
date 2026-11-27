//! Transición «contagio» entre fondos de escritorio, dibujada encima de awww. Vive solo lo que
//! dura un cambio (~2,1 s). Diseño: docs/superpowers/specs/2026-11-27-transicion-fondo-contagio-design.md
//!
//!   gigishell-transicion-fondo --nuevo RUTA   anima de lo que muestra awww a RUTA
//!   gigishell-transicion-fondo --comprobar    ¿hay layer-shell y EGL/GLES 3? (preflight)
//!
//! Códigos de salida: 0 completada (awww ya muestra RUTA) · 1 fallo (wallpaper.sh aplica el
//! fundido de awww) · 2 uso incorrecto · 3 el compositor no ofrece layer-shell o no hay EGL.

mod animacion;
mod awww;
mod brasa;
mod fallo;
mod gl;
mod imagenes;
mod mapa;
mod wayland;

use fallo::Fallo;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const USO: &str = "uso: gigishell-transicion-fondo --nuevo RUTA\n       gigishell-transicion-fondo --comprobar";
/// Si cargar (Wayland + decodificar + mapas + GL) tarda más, no se enseña nada: el fondo tiene
/// que cambiar ya, aunque sea con el fundido de awww.
const CARGA_MAX: Duration = Duration::from_millis(2500);
/// Sin aviso de fotograma en este tiempo (salida tapada por una ventana a pantalla completa) no se
/// dibuja: el reloj sigue y la animación acaba igual.
const ESPERA_EVENTOS_MS: i32 = 4;

fn main() -> ExitCode {
    let mut argumentos = std::env::args().skip(1);
    let mut nuevo: Option<PathBuf> = None;
    let mut comprobar = false;
    while let Some(a) = argumentos.next() {
        match a.as_str() {
            "--nuevo" => nuevo = argumentos.next().map(PathBuf::from),
            "--comprobar" => comprobar = true,
            _ => nuevo = None,
        }
    }
    let resultado = if comprobar {
        comprobar_soporte()
    } else {
        match nuevo {
            Some(n) if n.is_file() => ejecutar(&n),
            Some(n) => Err(Fallo::Error(format!("no existe: {}", n.display()))),
            None => Err(Fallo::Uso(USO.into())),
        }
    };
    match resultado {
        Ok(()) => ExitCode::SUCCESS,
        Err(f) => {
            eprintln!("gigishell-transicion-fondo: {}", f.mensaje());
            ExitCode::from(f.codigo())
        }
    }
}

fn comprobar_soporte() -> Result<(), Fallo> {
    let w = wayland::Wayland::conectar()?;
    gl::Gl::nuevo(w.conn.backend().display_ptr() as *mut _).map(|_| ())
}

fn ejecutar(nuevo: &Path) -> Result<(), Fallo> {
    let reloj = Instant::now();
    let en_awww = awww::consultar()?;
    let mut w = wayland::Wayland::conectar()?;

    // Solo se animan las salidas en las que awww enseña una imagen que sigue existiendo.
    let objetivos: Vec<(usize, PathBuf)> = w
        .estado
        .salidas
        .iter()
        .enumerate()
        .filter_map(|(i, s)| {
            let nombre = s.nombre.as_ref()?;
            let viejo = en_awww.iter().find(|a| &a.nombre == nombre)?.imagen.clone()?;
            viejo.is_file().then_some((i, viejo))
        })
        .collect();
    if objetivos.is_empty() {
        return Err(Fallo::Error("ninguna salida muestra una imagen de la que partir".into()));
    }
    w.crear_superficies(&objetivos.iter().map(|o| o.0).collect::<Vec<_>>())?;
    let tamanos: Vec<(u32, u32)> = objetivos.iter().map(|(i, _)| w.tam_fisico(*i)).collect();

    let semilla = SystemTime::now().duration_since(UNIX_EPOCH).map_or(1, |d| d.as_nanos() as u64);
    let (nuevo_img, viejos) = std::thread::scope(|s| {
        let h_nuevo = s.spawn(|| imagenes::abrir(nuevo));
        let h_viejos: Vec<_> = objetivos
            .iter()
            .zip(&tamanos)
            .enumerate()
            .map(|(k, ((_, ruta), &(ancho, alto)))| {
                s.spawn(move || -> Result<(image::RgbImage, mapa::Mapa), Fallo> {
                    let viejo = imagenes::cubrir(&imagenes::abrir(ruta)?, ancho, alto);
                    let (gw, gh) = mapa::dimensiones(ancho, alto);
                    Ok((viejo, mapa::generar(gw, gh, semilla ^ (k as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15))))
                })
            })
            .collect();
        let nuevo_img = h_nuevo.join().unwrap_or_else(|_| Err(Fallo::Error("hilo".into())));
        let viejos: Vec<_> = h_viejos.into_iter().map(|h| h.join().unwrap_or_else(|_| Err(Fallo::Error("hilo".into())))).collect();
        (nuevo_img, viejos)
    });
    let nuevo_img = nuevo_img?;
    let mut cargas = Vec::with_capacity(objetivos.len());
    for (viejo, &(ancho, alto)) in viejos.into_iter().zip(&tamanos) {
        let (viejo, mapa) = viejo?;
        cargas.push(gl::Carga { viejo, nuevo: imagenes::cubrir(&nuevo_img, ancho, alto), mapa });
    }
    drop(nuevo_img);

    let cache = std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_default()
        .join(".cache/gigishell/acento-fondo.json");
    let brasa = brasa::elegir(&cache, nuevo, &cargas[0].nuevo);
    let semilla_shader = (semilla % 1000) as f32 / 10.0;

    let gl = gl::Gl::nuevo(w.conn.backend().display_ptr() as *mut _)?;
    let mut lienzos = Vec::with_capacity(objetivos.len());
    for ((i, _), (carga, &tam)) in objetivos.iter().zip(cargas.into_iter().zip(&tamanos)) {
        w.aplicar_viewport(*i);
        lienzos.push(gl.lienzo(&w.superficie(*i).wl_surface, tam, carga)?);
    }
    if reloj.elapsed() > CARGA_MAX {
        return Err(Fallo::Error(format!("carga lenta ({} ms)", reloj.elapsed().as_millis())));
    }

    let origen = Instant::now();
    let mut anim = animacion::Animacion::nueva(0.0);
    let mut relevo: Option<std::process::Child> = None;
    let (mut fotogramas, mut peor, mut ultimo): (u32, f64, Option<f64>) = (0, 0.0, None);
    loop {
        let ahora = origen.elapsed().as_secs_f64();
        if let Some(hijo) = relevo.as_mut() {
            if let Some(estado) = hijo.try_wait().map_err(|e| Fallo::Error(format!("awww img: {e}")))? {
                if !estado.success() {
                    return Err(Fallo::Error("awww img falló durante el relevo".into()));
                }
                anim.relevo_confirmado(ahora);
                relevo = None;
            }
        }
        let paso = anim.avanzar(ahora);
        if paso.pedir_relevo {
            relevo = Some(awww::lanzar_relevo(nuevo)?);
        }
        if paso.terminado {
            if paso.t >= 1.0 && fotogramas > 0 {
                eprintln!(
                    "contagio: {fotogramas} fotogramas en {:.2} s ({:.0} fps), el peor de {:.0} ms",
                    animacion::DURACION,
                    fotogramas as f64 / animacion::DURACION,
                    peor * 1000.0
                );
            }
            return if paso.relevo_ok { Ok(()) } else { Err(Fallo::Error("awww no confirmó el relevo".into())) };
        }
        if w.alguna_cerrada() {
            return Err(Fallo::Error("el compositor cerró la capa".into()));
        }
        for (k, (i, _)) in objetivos.iter().enumerate() {
            if w.superficie(*i).frame_pendiente {
                continue;
            }
            w.pedir_fotograma(*i);
            gl.dibujar(&lienzos[k], paso.t, paso.fade, semilla_shader, brasa)?;
            if k == 0 && paso.t > 0.0 && paso.t < 1.0 {
                if let Some(u) = ultimo {
                    peor = peor.max(ahora - u);
                }
                ultimo = Some(ahora);
                fotogramas += 1;
            }
        }
        w.esperar(ESPERA_EVENTOS_MS)?;
    }
}
