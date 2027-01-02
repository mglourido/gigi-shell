//! El binario entero contra un compositor de mentira: los argumentos que le pasa AGS, qué
//! protocolos exige y con qué código sale en cada caso. Nunca toca el compositor de la sesión.

use std::io::{Read, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::thread;

const TODOS: &[(&str, u32)] = &[
    ("wl_shm", 1),
    ("ext_workspace_manager_v1", 1),
    ("ext_image_copy_capture_manager_v1", 1),
    ("hyprland_workspace_image_capture_source_manager_v1", 1),
];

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
        let ruta = std::env::temp_dir().join(format!("gigi-vista-{}-{nombre}", std::process::id()));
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

/// Código de salida y lo escrito en stderr, con `socket` como compositor.
fn lanzar(socket: &Path, argumentos: &[&str]) -> (i32, String) {
    let salida = Command::new(env!("CARGO_BIN_EXE_gigishell-vista-escritorio"))
        .args(argumentos)
        .env_clear()
        .env("WAYLAND_DISPLAY", socket)
        .stdin(Stdio::null())
        .output()
        .unwrap();
    (salida.status.code().unwrap(), String::from_utf8_lossy(&salida.stderr).into_owned())
}

#[test]
fn sin_compositor_las_ordenes_de_ags_se_entienden_y_salen_con_1() {
    let dir = Carpeta::nueva("ags");
    let nada = dir.0.join("no-hay");
    // La barra (`vistaEnVivo.ts`) y el menú de escritorios (`servicios/escritorios/capturaEscritorios.ts`).
    let ordenes: &[&str] = &[
        "--comprobar",
        "--escritorio 3 --ancho 160 --alto 90 --intervalo-ms 200 --recorte 0,30,0,0",
        "--sesiones --ancho 320 --alto 180 --intervalo-ms 100 --recorte 0,0,0,0 --buferes 3 \
         --intervalo-respaldo-ms 1000 --imagen-fija --solo-refinado",
    ];
    for orden in ordenes {
        let argumentos: Vec<&str> = orden.split_whitespace().collect();
        let (codigo, error) = lanzar(&nada, &argumentos);
        assert_eq!(codigo, 1, "{orden}: {error}");
        assert!(!error.contains("uso:"), "{orden}");
    }
}

#[test]
fn un_uso_incorrecto_sale_con_2_antes_de_conectar() {
    let dir = Carpeta::nueva("uso");
    let nada = dir.0.join("no-hay");
    for orden in [
        "",
        "--ancho 1 --alto 1",
        "--escritorio 1 --sesiones --ancho 1 --alto 1",
        "--escritorio 1 --alto 1",
        "--escritorio 1 --ancho 1",
        "--escritorio 1 --ancho 0 --alto 1",
        "--escritorio 1 --ancho 1 --alto 1 --intervalo-ms 0",
        "--sesiones --ancho 1 --alto 1 --recorte mal",
        "--escritorio 1 --ancho 1 --alto 1 --sobra",
    ] {
        let (codigo, error) = lanzar(&nada, &orden.split_whitespace().collect::<Vec<_>>());
        assert_eq!(codigo, 2, "{orden}");
        assert!(error.contains("uso:"), "{orden}: {error}");
    }
}

#[test]
fn comprobar_exige_los_cuatro_protocolos_y_sale_con_3_nombrando_el_que_falta() {
    let dir = Carpeta::nueva("protocolos");
    let (codigo, error) = lanzar(&compositor(&dir.0, TODOS), &["--comprobar"]);
    assert_eq!(codigo, 0, "{error}");

    const SIN: [&[(&str, u32)]; 4] = [
        &[TODOS[1], TODOS[2], TODOS[3]],
        &[TODOS[0], TODOS[2], TODOS[3]],
        &[TODOS[0], TODOS[1], TODOS[3]],
        &[TODOS[0], TODOS[1], TODOS[2]],
    ];
    for (falta, globales) in SIN.into_iter().enumerate() {
        let socket = compositor(&dir.0, globales);
        // La barra distingue este 3 de un fallo: deja la etiqueta y no reintenta.
        for orden in ["--comprobar", "--escritorio 1 --ancho 8 --alto 8"] {
            let (codigo, error) = lanzar(&socket, &orden.split_whitespace().collect::<Vec<_>>());
            assert_eq!(codigo, 3, "{} con {orden}: {error}", TODOS[falta].0);
            assert!(error.contains(TODOS[falta].0), "{error}");
        }
    }
}
