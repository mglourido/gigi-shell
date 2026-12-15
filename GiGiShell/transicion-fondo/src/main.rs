//! Transiciones «contagio» y «perfil» entre fondos de escritorio, dibujadas encima de awww. Vive
//! solo lo que dura un cambio (~1–1,5 s). Diseño: docs/superpowers/specs/2026-11-27-transicion-fondo-contagio-design.md
//!
//!   gigishell-transicion-fondo --nuevo RUTA                 anima de lo que muestra awww a RUTA
//!   … --clave-de FONDO                                      los mapas de «perfil» y la exclusión
//!                                                           salen de FONDO, no de RUTA (un vídeo,
//!                                                           cuya RUTA es su primer fotograma)
//!   gigishell-transicion-fondo --nuevo RUTA --desde-negro   arranque: anima desde negro
//!   gigishell-transicion-fondo --comprobar                  ¿hay layer-shell y EGL/GLES 3? (preflight)
//!
//! Perfil si RUTA tiene sus mapas en caché (los prepara perfil.py desde Ajustes > Wallpapers) y no
//! está en la lista de exclusión; contagio en cualquier otro caso.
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
mod perfil;
mod wayland;

use fallo::Fallo;
use gl::Mapas;
use image::RgbImage;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const USO: &str = "uso: gigishell-transicion-fondo --nuevo RUTA [--clave-de FONDO] [--desde-negro]\n       gigishell-transicion-fondo --comprobar";
/// Si cargar (awww + Wayland + decodificar + mapas + GL) tarda más, no se enseña nada y se sale
/// con 1: el fondo tiene que cambiar ya, aunque sea con el fundido de awww. Lo vigila un hilo
/// aparte porque lo que se cuelga (awww, un roundtrip, una decodificación) no vuelve a mirar el reloj.
const CARGA_MAX: Duration = Duration::from_millis(2500);
/// Sin aviso de fotograma en este tiempo (salida tapada por una ventana a pantalla completa) no se
/// dibuja: el reloj sigue y la animación acaba igual.
const ESPERA_EVENTOS_MS: i32 = 4;

fn main() -> ExitCode {
    let mut argumentos = std::env::args().skip(1);
    let mut nuevo: Option<PathBuf> = None;
    let mut clave_de: Option<PathBuf> = None;
    let mut comprobar = false;
    let mut desde_negro = false;
    while let Some(a) = argumentos.next() {
        match a.as_str() {
            "--nuevo" => nuevo = argumentos.next().map(PathBuf::from),
            "--clave-de" => clave_de = argumentos.next().map(PathBuf::from),
            "--comprobar" => comprobar = true,
            "--desde-negro" => desde_negro = true,
            _ => nuevo = None,
        }
    }
    let resultado = if comprobar {
        comprobar_soporte()
    } else {
        match nuevo {
            Some(n) if n.is_file() => ejecutar(&n, clave_de.as_deref().unwrap_or(&n), desde_negro),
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

/// Sale con 1 si, pasado `CARGA_MAX`, la animación aún no ha empezado.
fn vigilar_carga(cargado: Arc<AtomicBool>) {
    std::thread::spawn(move || {
        std::thread::sleep(CARGA_MAX);
        if !cargado.load(Ordering::Acquire) {
            eprintln!("gigishell-transicion-fondo: carga lenta (más de {} ms)", CARGA_MAX.as_millis());
            // `_exit`, no `exit`: `exit` corre los atexit de Mesa, que esperan a sus hilos de trabajo
            // y se cuelgan si el principal está atascado dentro del controlador (justo el caso).
            unsafe { libc::_exit(1) };
        }
    });
}

fn ejecutar(nuevo: &Path, clave_de: &Path, desde_negro: bool) -> Result<(), Fallo> {
    let cargado = Arc::new(AtomicBool::new(false));
    vigilar_carga(cargado.clone());
    let en_awww = awww::consultar()?;
    let mut w = wayland::Wayland::conectar()?;

    // Solo se animan las salidas en las que awww enseña una imagen que sigue existiendo. Al arrancar
    // awww aún no enseña nada (negro): se animan todas las que conoce, desde negro.
    let objetivos: Vec<(usize, Option<PathBuf>)> = w
        .estado
        .salidas
        .iter()
        .enumerate()
        .filter_map(|(i, s)| {
            let nombre = s.nombre.as_ref()?;
            let en_salida = en_awww.iter().find(|a| &a.nombre == nombre)?;
            if desde_negro {
                return Some((i, None));
            }
            let viejo = en_salida.imagen.clone()?;
            viejo.is_file().then_some((i, Some(viejo)))
        })
        .collect();
    if objetivos.is_empty() {
        return Err(Fallo::Error("ninguna salida muestra una imagen de la que partir".into()));
    }
    w.crear_superficies(&objetivos.iter().map(|o| o.0).collect::<Vec<_>>())?;
    let tamanos: Vec<(u32, u32)> = objetivos.iter().map(|(i, _)| w.tam_fisico(*i)).collect();

    // Se decodifica cada imagen una sola vez: una por ruta distinta de las de awww (lo normal es
    // que todas las salidas muestren la misma) y la nueva; cada una se escala a los tamaños
    // distintos que necesitan sus salidas.
    let mut tamanos_distintos = tamanos.clone();
    tamanos_distintos.sort_unstable();
    tamanos_distintos.dedup();
    let mut grupos: Vec<(&Path, Vec<(u32, u32)>)> = Vec::new();
    let mut grupo_de: Vec<Option<usize>> = Vec::with_capacity(objetivos.len());
    for ((_, ruta), &tam) in objetivos.iter().zip(&tamanos) {
        let Some(ruta) = ruta else {
            grupo_de.push(None);
            continue;
        };
        let g = match grupos.iter().position(|(r, _)| *r == ruta.as_path()) {
            Some(g) => g,
            None => {
                grupos.push((ruta, Vec::new()));
                grupos.len() - 1
            }
        };
        if !grupos[g].1.contains(&tam) {
            grupos[g].1.push(tam);
        }
        grupo_de.push(Some(g));
    }

    let semilla = SystemTime::now().duration_since(UNIX_EPOCH).map_or(1, |d| d.as_nanos() as u64);
    let hilo_roto = || Fallo::Error("hilo de carga roto".into());
    // EGL se inicia en este hilo (sus objetos no cambian de hilo) mientras los demás decodifican.
    let (gl, nuevo_r, viejos_r, mapas_perfil, mapas_r) = std::thread::scope(|s| {
        let h_nuevo = s.spawn(|| imagenes::abrir_a_tamanos(nuevo, &tamanos_distintos));
        let h_viejos: Vec<_> = grupos.iter().map(|(ruta, tams)| s.spawn(move || imagenes::abrir_a_tamanos(ruta, tams))).collect();
        // Los mapas del perfil son dos PNG de ~1280 px: se leen antes de decidir si hacen falta
        // los del contagio.
        let mapas_perfil = perfil::buscar(clave_de).map(Arc::new);
        // Contagio: un mapa por salida (su propia semilla y proporción), barato frente a decodificar.
        let n_mapas = if mapas_perfil.is_some() { 0 } else { tamanos.len() };
        let h_mapas: Vec<_> = tamanos[..n_mapas]
            .iter()
            .enumerate()
            .map(|(k, &(ancho, alto))| {
                s.spawn(move || {
                    let (gw, gh) = mapa::dimensiones(ancho, alto);
                    mapa::generar(gw, gh, semilla ^ (k as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15))
                })
            })
            .collect();
        let gl = gl::Gl::nuevo(w.conn.backend().display_ptr() as *mut _);
        let nuevo_r = h_nuevo.join().unwrap_or_else(|_| Err(hilo_roto()));
        let viejos_r: Vec<_> = h_viejos.into_iter().map(|h| h.join().unwrap_or_else(|_| Err(hilo_roto()))).collect();
        let mapas_r: Vec<_> = h_mapas.into_iter().map(|h| h.join().map_err(|_| hilo_roto())).collect();
        (gl, nuevo_r, viejos_r, mapas_perfil, mapas_r)
    });
    let gl = gl?;
    let nuevo_r = nuevo_r?;
    let viejos_r = viejos_r.into_iter().collect::<Result<Vec<_>, _>>()?;
    let negro = Arc::new(RgbImage::new(1, 1));
    let mut mapas_r = mapas_r.into_iter();
    let mut cargas = Vec::with_capacity(objetivos.len());
    for (k, &tam) in tamanos.iter().enumerate() {
        let viejo = match grupo_de[k] {
            Some(g) => viejos_r[g][&tam].clone(),
            None => negro.clone(),
        };
        let mapas = match &mapas_perfil {
            Some(p) => Mapas::Perfil(p.clone()),
            None => Mapas::Contagio(mapas_r.next().ok_or_else(hilo_roto)??),
        };
        cargas.push(gl::Carga { viejo, nuevo: nuevo_r[&tam].clone(), mapas });
    }
    drop((viejos_r, nuevo_r));

    let cache = std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_default()
        .join(".cache/gigishell/acento-fondo.json");
    let brasa = brasa::elegir(&cache, nuevo, &cargas[0].nuevo);
    let colores = gl::Colores { brasa, tinta: brasa::tinta(brasa) };
    let (nombre_modo, duracion) = match mapas_perfil {
        Some(_) => ("perfil", animacion::DURACION_PERFIL),
        None => ("contagio", animacion::DURACION_CONTAGIO),
    };
    drop(mapas_perfil);
    let semilla_shader = (semilla % 1000) as f32 / 10.0;

    let mut lienzos = Vec::with_capacity(objetivos.len());
    for ((i, _), (carga, &tam)) in objetivos.iter().zip(cargas.into_iter().zip(&tamanos)) {
        w.aplicar_viewport(*i);
        lienzos.push(gl.lienzo(&w.superficie(*i).wl_surface, tam, carga)?);
    }

    cargado.store(true, Ordering::Release);
    let origen = Instant::now();
    let mut anim = animacion::Animacion::nueva(0.0, duracion);
    let mut relevo: Option<std::process::Child> = None;
    let mut relevo_hecho = false;
    let resultado = (|| -> Result<(), Fallo> {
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
                    relevo_hecho = true;
                }
            }
            let paso = anim.avanzar(ahora);
            if paso.pedir_relevo {
                relevo = Some(awww::lanzar_relevo(nuevo)?);
            }
            if paso.terminado {
                if paso.t >= 1.0 && fotogramas > 0 {
                    eprintln!(
                        "{nombre_modo}: {fotogramas} fotogramas en {duracion:.2} s ({:.0} fps), el peor de {:.0} ms",
                        fotogramas as f64 / duracion,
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
                gl.dibujar(&lienzos[k], paso.t, paso.fade, semilla_shader, &colores)?;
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
    })();
    // Si se sale con un `awww img` aún en marcha, se espera a que acabe: wallpaper.sh aplicaría su
    // fundido en paralelo y las dos órdenes competirían. Si terminó bien, el fondo nuevo ya está.
    if let Some(mut hijo) = relevo.take() {
        relevo_hecho = hijo.wait().is_ok_and(|e| e.success());
    }
    // Con el relevo hecho awww ya muestra el fondo nuevo: un fallo posterior (capa cerrada, error
    // al dibujar) solo corta el adorno, no es un fallo del cambio.
    match resultado {
        Err(_) if relevo_hecho => Ok(()),
        r => r,
    }
}
