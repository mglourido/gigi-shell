//! El binario entero con `brightnessctl`, `ddcutil` y `timeout` falsos: qué órdenes lanza y con qué
//! código sale. Corre dentro de `bwrap` con un `/sys/class/backlight` propio, para probar el camino
//! del portátil y el del sobremesa en cualquier equipo. El PATH solo tiene los falsos: el brillo
//! real no se puede tocar.

use std::fs::{self, File};
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, SystemTime};

const BINARIO: &str = env!("CARGO_BIN_EXE_gigishell-brillo");

#[derive(Clone, Copy, PartialEq)]
enum Equipo {
    Portatil,
    Sobremesa,
}

struct Mesa {
    raiz: PathBuf,
    equipo: Equipo,
}

impl Mesa {
    /// `None` si aquí no se puede montar (sin `bwrap` o sin espacios de nombres): `instalar.sh`
    /// pasa estos tests y no puede fallar por eso.
    fn nueva(nombre: &str, equipo: Equipo) -> Option<Self> {
        let raiz = std::env::temp_dir().join(format!("gigi-brillo-{}-{nombre}", std::process::id()));
        let _ = fs::remove_dir_all(&raiz);
        for d in ["bin", "run"] {
            fs::create_dir_all(raiz.join(d)).unwrap();
        }
        fs::write(raiz.join("ordenes"), "").unwrap();
        let mesa = Mesa { raiz, equipo };
        let vale = mesa.bwrap().arg("true").stdout(Stdio::null()).stderr(Stdio::null()).status();
        if !vale.is_ok_and(|s| s.success()) {
            eprintln!("omitido: sin bwrap utilizable");
            return None;
        }
        mesa.falso("timeout", "shift; exec \"$@\"");
        Some(mesa)
    }

    fn bwrap(&self) -> Command {
        // Por ruta: el hijo recibe un PATH que solo tiene los falsos.
        let mut c = Command::new("/usr/bin/bwrap");
        c.args(["--dev-bind", "/", "/", "--tmpfs", "/sys/class/backlight"]);
        if self.equipo == Equipo::Portatil {
            c.args(["--dir", "/sys/class/backlight/panel"]);
        }
        c.arg("--");
        c
    }

    fn en(&self, fichero: &str) -> PathBuf {
        self.raiz.join(fichero)
    }

    /// Un falso apunta cómo lo llamaron y después hace `cuerpo` (solo órdenes internas de sh).
    fn falso(&self, nombre: &str, cuerpo: &str) {
        let ruta = self.en("bin").join(nombre);
        let apunte = if nombre == "timeout" {
            String::new()
        } else {
            format!("echo \"{nombre} $*\" >> '{}'\n", self.en("ordenes").display())
        };
        fs::write(&ruta, format!("#!/bin/sh\n{apunte}{cuerpo}\n")).unwrap();
        fs::set_permissions(&ruta, fs::Permissions::from_mode(0o755)).unwrap();
    }

    fn pulsar(&self, argumentos: &[&str]) -> i32 {
        self.bwrap()
            .arg(BINARIO)
            .args(argumentos)
            .env_clear()
            .env("PATH", self.en("bin"))
            .env("XDG_RUNTIME_DIR", self.en("run"))
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .unwrap()
            .code()
            .unwrap()
    }

    /// Lo llamado desde la última vez.
    fn ordenes(&self) -> Vec<String> {
        let texto = fs::read_to_string(self.en("ordenes")).unwrap();
        fs::write(self.en("ordenes"), "").unwrap();
        texto.lines().map(str::to_owned).collect()
    }

    fn cache(&self) -> Option<String> {
        fs::read_to_string(self.en("run/gigishell-brillo")).ok().map(|s| s.trim().to_owned())
    }

    fn cache_de_hace(&self, contenido: &str, segundos: u64) {
        let ruta = self.en("run/gigishell-brillo");
        fs::write(&ruta, contenido).unwrap();
        let cuando = SystemTime::now() - Duration::from_secs(segundos);
        File::options().write(true).open(ruta).unwrap().set_modified(cuando).unwrap();
    }

    /// Un monitor externo en el bus `bus` que está a `actual` sobre 100.
    fn monitor(&self, bus: u32, actual: u32) {
        self.monitor_vcp(bus, actual, 100);
    }

    fn monitor_vcp(&self, bus: u32, actual: u32, max: u32) {
        self.falso(
            "ddcutil",
            &format!(
                "case \"$*\" in\n\
                 'detect --terse') echo 'Display 1'; echo '   I2C bus:  /dev/i2c-{bus}' ;;\n\
                 '--bus {bus} getvcp 10 --terse') echo 'VCP 10 C {actual} {max}' ;;\n\
                 '--bus {bus} --noverify setvcp 10 '*) exit 0 ;;\n\
                 *) exit 1 ;;\n\
                 esac"
            ),
        );
    }
}

impl Drop for Mesa {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.raiz);
    }
}

fn panel(mesa: &Mesa, linea: &str) {
    mesa.falso("brightnessctl", &format!("case \"$*\" in *' -m') echo '{linea}' ;; esac"));
}

#[test]
fn sin_un_argumento_valido_no_toca_nada() {
    let Some(mesa) = Mesa::nueva("uso", Equipo::Portatil) else { return };
    panel(&mesa, "panel,backlight,50,50%,100");
    for argumentos in [&[][..], &["arriba"][..], &["--up"][..]] {
        assert_eq!(mesa.pulsar(argumentos), 2, "{argumentos:?}");
    }
    assert!(mesa.ordenes().is_empty());
}

#[test]
fn en_el_portatil_mueve_el_panel_solo_de_la_clase_backlight() {
    let Some(mesa) = Mesa::nueva("panel", Equipo::Portatil) else { return };
    panel(&mesa, "panel,backlight,120,50%,240");
    mesa.monitor(7, 50);
    // hw 50 % es un compuesto de 67,5 %: un salto lo deja en 77,5 % o 57,5 %.
    for (tecla, porcentaje) in [("up", "65%"), ("down", "35%")] {
        assert_eq!(mesa.pulsar(&[tecla]), 0);
        assert_eq!(
            mesa.ordenes(),
            ["brightnessctl -c backlight -m".to_owned(), format!("brightnessctl -c backlight -n2 s {porcentaje}")],
            "{tecla}: con panel interno no se habla con ddcutil"
        );
    }
}

#[test]
fn si_brightnessctl_falla_o_responde_raro_sale_con_1_sin_escribir() {
    let Some(mesa) = Mesa::nueva("panel-roto", Equipo::Portatil) else { return };
    for cuerpo in [
        "exit 1",
        "echo basura",
        "echo panel,backlight,5,0%,0",
        "echo panel,backlight,NaN,NaN%,100",
        "echo panel,backlight,120,120%,100",
    ] {
        mesa.falso("brightnessctl", cuerpo);
        assert_eq!(mesa.pulsar(&["up"]), 1, "{cuerpo}");
        assert_eq!(mesa.ordenes(), ["brightnessctl -c backlight -m"], "{cuerpo}");
    }
}

#[test]
fn en_el_sobremesa_detecta_el_bus_y_la_tecla_repetida_reutiliza_la_cache() {
    let Some(mesa) = Mesa::nueva("ddc", Equipo::Sobremesa) else { return };
    mesa.monitor(7, 50);
    assert_eq!(mesa.pulsar(&["up"]), 0);
    assert_eq!(
        mesa.ordenes(),
        [
            "ddcutil detect --terse",
            "ddcutil --bus 7 getvcp 10 --terse",
            "ddcutil --bus 7 --noverify setvcp 10 65"
        ]
    );
    assert_eq!(mesa.cache().as_deref(), Some("7 100 65"));

    mesa.cache_de_hace("7 100 65\n", 0);
    assert_eq!(mesa.pulsar(&["up"]), 0);
    assert_eq!(mesa.ordenes(), ["ddcutil --bus 7 --noverify setvcp 10 80"], "sin releer el monitor");
    assert_eq!(mesa.cache().as_deref(), Some("7 100 80"));
}

#[test]
fn pasada_la_vigencia_relee_el_valor_pero_no_vuelve_a_detectar() {
    let Some(mesa) = Mesa::nueva("ddc-vieja", Equipo::Sobremesa) else { return };
    mesa.monitor(7, 20);
    // AGS u otro lo han movido desde que se guardó el 90.
    mesa.cache_de_hace("7 100 90\n", 60);
    assert_eq!(mesa.pulsar(&["up"]), 0);
    assert_eq!(
        mesa.ordenes(),
        ["ddcutil --bus 7 getvcp 10 --terse", "ddcutil --bus 7 --noverify setvcp 10 35"]
    );
}

#[test]
fn si_el_bus_guardado_ya_no_contesta_se_vuelve_a_detectar() {
    let Some(mesa) = Mesa::nueva("ddc-bus", Equipo::Sobremesa) else { return };
    mesa.monitor(9, 50);
    mesa.cache_de_hace("4 100 50\n", 60);
    assert_eq!(mesa.pulsar(&["down"]), 0);
    assert_eq!(
        mesa.ordenes(),
        [
            "ddcutil --bus 4 getvcp 10 --terse",
            "ddcutil detect --terse",
            "ddcutil --bus 9 getvcp 10 --terse",
            "ddcutil --bus 9 --noverify setvcp 10 35"
        ]
    );
}

#[test]
fn sin_monitor_o_si_la_escritura_falla_sale_con_1_y_no_guarda() {
    let Some(mesa) = Mesa::nueva("ddc-fallo", Equipo::Sobremesa) else { return };
    mesa.falso("ddcutil", "echo 'No monitor detected'");
    assert_eq!(mesa.pulsar(&["up"]), 1);
    assert_eq!(mesa.ordenes(), ["ddcutil detect --terse"]);
    assert_eq!(mesa.cache(), None);

    mesa.cache_de_hace("7 100 50\n", 0);
    mesa.falso("ddcutil", "exit 1");
    assert_eq!(mesa.pulsar(&["up"]), 1);
    assert_eq!(mesa.cache().as_deref(), Some("7 100 50"), "no se apunta un valor que no se puso");
}

#[test]
fn cache_ddc_incompleta_o_fuera_de_rango_se_relee() {
    let Some(mesa) = Mesa::nueva("ddc-cache-rota", Equipo::Sobremesa) else { return };
    mesa.monitor(7, 50);
    for (cache, ordenes) in [
        ("7 100", vec!["ddcutil --bus 7 getvcp 10 --terse", "ddcutil --bus 7 --noverify setvcp 10 65"]),
        ("7 100 NaN", vec!["ddcutil --bus 7 getvcp 10 --terse", "ddcutil --bus 7 --noverify setvcp 10 65"]),
        (
            "7 NaN 90",
            vec![
                "ddcutil detect --terse",
                "ddcutil --bus 7 getvcp 10 --terse",
                "ddcutil --bus 7 --noverify setvcp 10 65",
            ],
        ),
        (
            "7 100 110",
            vec!["ddcutil --bus 7 getvcp 10 --terse", "ddcutil --bus 7 --noverify setvcp 10 65"],
        ),
    ] {
        mesa.cache_de_hace(&format!("{cache}\n"), 0);
        assert_eq!(mesa.pulsar(&["up"]), 0, "cache: {cache}");
        assert_eq!(mesa.ordenes(), ordenes, "cache: {cache}");
    }
}

#[test]
fn lectura_ddc_con_actual_mayor_que_maximo_parte_del_maximo() {
    let Some(mesa) = Mesa::nueva("ddc-vcp-raro", Equipo::Sobremesa) else { return };
    mesa.monitor_vcp(7, 110, 100);
    assert_eq!(mesa.pulsar(&["down"]), 0);
    assert_eq!(
        mesa.ordenes(),
        [
            "ddcutil detect --terse",
            "ddcutil --bus 7 getvcp 10 --terse",
            "ddcutil --bus 7 --noverify setvcp 10 85",
        ]
    );
}

#[test]
fn con_otra_pulsacion_en_vuelo_la_nueva_se_descarta() {
    let Some(mesa) = Mesa::nueva("candado", Equipo::Sobremesa) else { return };
    mesa.monitor(7, 50);
    let candado = File::create(mesa.en("run/gigishell-brillo.lock")).unwrap();
    candado.lock().unwrap();
    assert_eq!(mesa.pulsar(&["up"]), 0);
    assert!(mesa.ordenes().is_empty(), "dos a la vez se pelearían por el bus I2C");
    candado.unlock().unwrap();
    assert_eq!(mesa.pulsar(&["up"]), 0);
    assert!(!mesa.ordenes().is_empty());
}

#[test]
fn las_constantes_que_compara_preflight_son_suelo_y_salto() {
    let salida = Command::new(BINARIO).arg("--constantes").output().unwrap();
    assert!(salida.status.success());
    let numeros: Vec<f64> =
        String::from_utf8_lossy(&salida.stdout).split_whitespace().map(|n| n.parse().unwrap()).collect();
    assert_eq!(numeros.len(), 2);
    assert!(numeros.iter().all(|n| (0.0..1.0).contains(n) && *n > 0.0), "{numeros:?}");
}
