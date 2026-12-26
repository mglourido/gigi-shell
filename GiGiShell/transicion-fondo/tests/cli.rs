//! El binario entero contra un compositor y un `awww` de mentira: lo que `wallpaper.sh` le pasa y
//! los códigos de salida por los que este decide aplicar su propio fundido. No llega a dibujar (no
//! hay salidas), así que no toca la GPU, el compositor de la sesión ni el fondo.

use std::io::{Read, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;

const SIN_CAPAS: &[(&str, u32)] = &[("wl_compositor", 6)];
const SIN_SALIDAS: &[(&str, u32)] = &[("wl_compositor", 6), ("zwlr_layer_shell_v1", 4)];

/// Compositor de mentira: solo sabe anunciar `globales` y contestar a `wl_display.sync`, que es
/// todo lo que se habla antes de decidir si el compositor vale. Devuelve la ruta de su socket.
fn compositor(dir: &Path, globales: &'static [(&'static str, u32)]) -> PathBuf {
    let ruta = dir.join("wayland-falso");
    let _ = std::fs::remove_file(&ruta);
    let escucha = UnixListener::bind(&ruta).unwrap();
    thread::spawn(move || {
        for cliente in escucha.incoming().flatten() {
            thread::spawn(move || atender(cliente, globales));
        }
    });
    ruta
}

fn atender(mut cliente: UnixStream, globales: &[(&str, u32)]) {
    let palabra = |b: &[u8]| u32::from_ne_bytes(b.try_into().unwrap());
    let mensaje = |objeto: u32, codigo: u32, cuerpo: &[u8]| {
        let mut m = objeto.to_ne_bytes().to_vec();
        m.extend_from_slice(&((((cuerpo.len() + 8) as u32) << 16) | codigo).to_ne_bytes());
        m.extend_from_slice(cuerpo);
        m
    };
    let mut cabecera = [0u8; 8];
    while cliente.read_exact(&mut cabecera).is_ok() {
        let (objeto, resto) = (palabra(&cabecera[..4]), palabra(&cabecera[4..]));
        let mut cuerpo = vec![0u8; (resto >> 16) as usize - 8];
        if cliente.read_exact(&mut cuerpo).is_err() {
            return;
        }
        if objeto != 1 {
            continue;
        }
        let nuevo = palabra(&cuerpo[..4]);
        let mut respuesta = Vec::new();
        if resto & 0xffff == 1 {
            // get_registry: un `global` por cada uno.
            for (i, (interfaz, version)) in globales.iter().enumerate() {
                let mut c = (i as u32 + 1).to_ne_bytes().to_vec();
                c.extend_from_slice(&(interfaz.len() as u32 + 1).to_ne_bytes());
                c.extend_from_slice(interfaz.as_bytes());
                c.resize(c.len() + 4 - interfaz.len() % 4, 0);
                c.extend_from_slice(&version.to_ne_bytes());
                respuesta.extend(mensaje(nuevo, 0, &c));
            }
        } else {
            // sync: `done` y liberar el identificador.
            respuesta.extend(mensaje(nuevo, 0, &0u32.to_ne_bytes()));
            respuesta.extend(mensaje(1, 1, &nuevo.to_ne_bytes()));
        }
        if cliente.write_all(&respuesta).is_err() {
            return;
        }
    }
}

struct Carpeta(PathBuf);

impl Carpeta {
    fn nueva(nombre: &str) -> Self {
        let ruta = std::env::temp_dir().join(format!("gigi-trans-{}-{nombre}", std::process::id()));
        let _ = std::fs::remove_dir_all(&ruta);
        std::fs::create_dir_all(&ruta).unwrap();
        Carpeta(ruta)
    }
}

impl Drop for Carpeta {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Deja en `dir` un `awww` que ejecuta `cuerpo` y apunta cómo lo llamaron.
fn awww(dir: &Path, cuerpo: &str) {
    let ruta = dir.join("awww");
    let ordenes = dir.join("ordenes").display().to_string();
    std::fs::write(&ruta, format!("#!/bin/sh\necho \"$*\" >> '{ordenes}'\n{cuerpo}\n")).unwrap();
    std::fs::set_permissions(&ruta, std::fs::Permissions::from_mode(0o755)).unwrap();
}

/// Código de salida y lo escrito en stderr. El PATH solo tiene el `awww` falso.
fn lanzar(dir: &Path, socket: &Path, argumentos: &[&str]) -> (i32, String) {
    let salida = Command::new(env!("CARGO_BIN_EXE_gigishell-transicion-fondo"))
        .args(argumentos)
        .env_clear()
        .env("PATH", dir)
        .env("HOME", dir)
        .env("WAYLAND_DISPLAY", socket)
        .stdin(Stdio::null())
        .output()
        .unwrap();
    (salida.status.code().unwrap(), String::from_utf8_lossy(&salida.stderr).into_owned())
}

#[test]
fn un_uso_incorrecto_sale_con_2_y_un_fondo_que_no_existe_con_1() {
    let dir = Carpeta::nueva("uso");
    awww(&dir.0, "exit 0");
    let nada = dir.0.join("no-hay");
    for argumentos in [&[][..], &["--nuevo"][..], &["--desde-negro"][..], &["--nuevo", "/x", "--sobra"][..]] {
        assert_eq!(lanzar(&dir.0, &nada, argumentos).0, 2, "{argumentos:?}");
    }
    let (codigo, error) = lanzar(&dir.0, &nada, &["--nuevo", "/no/existe.png"]);
    assert_eq!(codigo, 1, "{error}");
    assert!(error.contains("/no/existe.png"), "{error}");
    assert!(!dir.0.join("ordenes").exists(), "sin nada que animar no se pregunta a awww");
}

#[test]
fn las_ordenes_de_wallpaper_sh_se_entienden_y_sin_salidas_salen_con_1_sin_cambiar_el_fondo() {
    let dir = Carpeta::nueva("sin-salidas");
    awww(&dir.0, "echo ': eDP-1: 1920x1080, scale: 1, currently displaying: image: /x.png'");
    let fondo = dir.0.join("fondo con espacios.png");
    std::fs::write(&fondo, "").unwrap();
    let fondo = fondo.to_str().unwrap();
    let socket = compositor(&dir.0, SIN_SALIDAS);
    for extra in [&[][..], &["--desde-negro"][..]] {
        let mut argumentos = vec!["--nuevo", fondo, "--clave-de", "/otro/video.mp4"];
        argumentos.extend_from_slice(extra);
        let (codigo, error) = lanzar(&dir.0, &socket, &argumentos);
        assert_eq!(codigo, 1, "{error}");
        assert!(error.contains("ninguna salida"), "{error}");
    }
    let ordenes = std::fs::read_to_string(dir.0.join("ordenes")).unwrap();
    assert_eq!(ordenes, "query\nquery\n", "solo se consulta: el fundido lo pone wallpaper.sh");
}

#[test]
fn si_awww_no_contesta_sale_con_1() {
    let dir = Carpeta::nueva("awww");
    awww(&dir.0, "exit 1");
    let fondo = dir.0.join("f.png");
    std::fs::write(&fondo, "").unwrap();
    let socket = compositor(&dir.0, SIN_SALIDAS);
    let (codigo, error) = lanzar(&dir.0, &socket, &["--nuevo", fondo.to_str().unwrap()]);
    assert_eq!(codigo, 1, "{error}");
    assert!(error.contains("awww query"), "{error}");
}

#[test]
fn sin_layer_shell_sale_con_3_y_sin_compositor_con_1() {
    let dir = Carpeta::nueva("soporte");
    awww(&dir.0, "exit 0");
    let fondo = dir.0.join("f.png");
    std::fs::write(&fondo, "").unwrap();
    let fondo = fondo.to_str().unwrap();
    for (globales, falta) in [(SIN_CAPAS, "zwlr_layer_shell_v1"), (&[][..], "wl_compositor")] {
        let socket = compositor(&dir.0, globales);
        for argumentos in [&["--comprobar"][..], &["--nuevo", fondo][..]] {
            let (codigo, error) = lanzar(&dir.0, &socket, argumentos);
            assert_eq!(codigo, 3, "{argumentos:?}: {error}");
            assert!(error.contains(falta), "{error}");
        }
    }
    assert_eq!(lanzar(&dir.0, &dir.0.join("no-hay"), &["--comprobar"]).0, 1);
}
