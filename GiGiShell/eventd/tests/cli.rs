//! El binario entero en modo simulado (`--stdin`): de una línea del journal a un aviso, con los
//! ajustes de `security.json`, sin mandar notificaciones ni escribir estado.

use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Output, Stdio};

const SUDO: &str = "sudo[100]:   ana : 3 incorrect password attempts ; PWD=/tmp ; USER=root ; COMMAND=/usr/bin/true";
const OOM: &str = "kernel: Out of memory: Killed process 4321 (inventado) total-vm:1000kB";

fn casa(nombre: &str, seguridad: Option<&str>) -> PathBuf {
    let casa = std::env::temp_dir().join(format!("gigi-eventd-{}-{nombre}", std::process::id()));
    let _ = std::fs::remove_dir_all(&casa);
    std::fs::create_dir_all(&casa).unwrap();
    if let Some(json) = seguridad {
        std::fs::create_dir_all(casa.join(".config/gigishell")).unwrap();
        std::fs::write(casa.join(".config/gigishell/security.json"), json).unwrap();
    }
    casa
}

fn correr(casa: &PathBuf, args: &[&str], entrada: &str) -> Output {
    correr_con_config(casa, args, entrada, None)
}

fn correr_con_config(casa: &PathBuf, args: &[&str], entrada: &str, config: Option<&PathBuf>) -> Output {
    let mut hijo = Command::new(env!("CARGO_BIN_EXE_gigishell-eventd"))
        .args(args)
        .env_clear()
        .env("HOME", casa)
        .envs(config.map(|ruta| ("XDG_CONFIG_HOME", ruta)))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    // Si el proceso ya ha salido (argumento erróneo), la tubería está cerrada: no es un fallo.
    let _ = hijo.stdin.take().unwrap().write_all(entrada.as_bytes());
    hijo.wait_with_output().unwrap()
}

fn avisos(nombre: &str, seguridad: Option<&str>, lineas: &[&str]) -> String {
    let casa = casa(nombre, seguridad);
    let salida = correr(&casa, &["--stdin"], &format!("{}\n", lineas.join("\n")));
    let _ = std::fs::remove_dir_all(&casa);
    assert!(salida.status.success(), "{salida:?}");
    String::from_utf8(salida.stdout).unwrap()
}

#[test]
fn una_linea_del_journal_acaba_en_un_aviso_con_su_identidad() {
    let texto = avisos("avisos", None, &[SUDO, OOM]);
    assert!(texto.contains("[sudo.fallo-autenticacion] (critical"), "{texto}");
    assert!(texto.contains("3 fallos de sudo"), "{texto}");
    assert!(texto.contains("[kernel.oom] (critical"), "{texto}");
    assert!(texto.contains("Proceso: inventado"), "{texto}");
    // Lo que no dice nada de seguridad no avisa.
    assert_eq!(avisos("ruido", None, &["kernel: usb 1-1: new device", "systemd[1]: Started algo."]), "");
}

#[test]
fn lo_apagado_en_ajustes_calla_y_un_fichero_roto_no_apaga_nada() {
    let texto = avisos("apagado", Some(r#"{"oomKiller":false}"#), &[SUDO, OOM]);
    assert!(texto.contains("[sudo.") && !texto.contains("[kernel.oom]"), "{texto}");
    for (nombre, json) in [("roto", "{"), ("lista", "[1]"), ("cadena", r#"{"oomKiller":"false"}"#)] {
        let texto = avisos(nombre, Some(json), &[OOM]);
        assert!(texto.contains("[kernel.oom]"), "{json}: {texto}");
    }
}

#[test]
fn los_ajustes_xdg_tienen_precedencia_sobre_el_home() {
    let casa = casa("xdg", Some("{}"));
    let config = casa.join("config-personalizada");
    std::fs::create_dir_all(config.join("gigishell")).unwrap();
    std::fs::write(config.join("gigishell/security.json"), r#"{"oomKiller":false}"#).unwrap();

    let salida = correr_con_config(&casa, &["--stdin"], &format!("{SUDO}\n{OOM}\n"), Some(&config));
    let _ = std::fs::remove_dir_all(&casa);
    assert!(salida.status.success(), "{salida:?}");
    let texto = String::from_utf8(salida.stdout).unwrap();
    assert!(texto.contains("[sudo.") && !texto.contains("[kernel.oom]"), "{texto}");
}

#[test]
fn leer_de_stdin_no_deja_nada_en_el_home() {
    let casa = casa("limpio", None);
    assert!(correr(&casa, &["--stdin"], &format!("{SUDO}\n{OOM}\n")).status.success());
    assert_eq!(std::fs::read_dir(&casa).unwrap().count(), 0);
    let _ = std::fs::remove_dir_all(&casa);
}

#[test]
fn version_y_argumentos_erroneos() {
    let casa = casa("args", None);
    // bin/preflight.sh se fía de esta línea para saber si el binario instalado está al día.
    let version = correr(&casa, &["--version"], "");
    assert!(version.status.success());
    assert_eq!(String::from_utf8_lossy(&version.stdout), format!("gigishell-eventd {}\n", env!("CARGO_PKG_VERSION")));
    for args in [&["--verbose"][..], &["--pedir"], &["--pedir", "analizar"]] {
        let salida = correr(&casa, args, "");
        assert_eq!(salida.status.code(), Some(2), "{args:?}");
        assert!(salida.stdout.is_empty(), "{args:?}");
    }
    let _ = std::fs::remove_dir_all(&casa);
}

/// Las claves que escribe Ajustes > Seguridad y las que el monitor atiende son las mismas.
#[test]
fn las_claves_de_seguridad_son_las_de_ajustes() {
    let rust = include_str!("../src/sistema.rs");
    let ajustes = include_str!("../../ags/servicios/seguridad/preferencias.ts");
    let claves = |texto: &str, desde: &str, hasta: &str| -> Vec<String> {
        let tramo = &texto[texto.find(desde).expect(desde) + desde.len()..];
        let tramo = &tramo[..tramo.find(hasta).expect(hasta)];
        let mut lista: Vec<String> = tramo.split('"').skip(1).step_by(2).map(String::from).collect();
        lista.sort();
        lista
    };
    let monitor = claves(rust, "const CLAVES: &[&str] = &[", "];");
    assert!(monitor.len() > 10);
    assert_eq!(monitor, claves(ajustes, "export type SecurityKey =", "\n\n"));
}
