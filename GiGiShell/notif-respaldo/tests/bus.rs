//! El binario entero contra un bus D-Bus privado: cuándo toma el nombre de las notificaciones,
//! qué guarda y cuándo se retira. El bus no tiene directorios de servicios, así que una llamada
//! nunca puede activar el demonio instalado en el equipo.

use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

use zbus::blocking::connection::Builder;
use zbus::blocking::fdo::DBusProxy;
use zbus::blocking::{Connection, Proxy};
use zbus::zvariant::Value;

const NOMBRE: &str = "org.freedesktop.Notifications";
const AGS: &str = "io.Astal.ags";
const PLAZO: Duration = Duration::from_secs(20);

struct Bus {
    demonio: Child,
    direccion: String,
    casa: PathBuf,
}

impl Bus {
    /// `None` sin `dbus-daemon`: `instalar.sh` pasa estos tests y no puede fallar por eso.
    fn nuevo(nombre: &str) -> Option<Self> {
        if Command::new("dbus-daemon").arg("--version").stdout(Stdio::null()).status().is_err() {
            eprintln!("omitido: sin dbus-daemon");
            return None;
        }
        let casa = std::env::temp_dir().join(format!("gigi-notif-{}-{nombre}", std::process::id()));
        let _ = std::fs::remove_dir_all(&casa);
        std::fs::create_dir_all(&casa).unwrap();
        let config = casa.join("bus.conf");
        std::fs::write(
            &config,
            "<busconfig><type>session</type><listen>unix:tmpdir=/tmp</listen>\
             <policy context=\"default\"><allow send_destination=\"*\" eavesdrop=\"true\"/>\
             <allow eavesdrop=\"true\"/><allow own=\"*\"/></policy></busconfig>",
        )
        .unwrap();
        let mut demonio = Command::new("dbus-daemon")
            .arg(format!("--config-file={}", config.display()))
            .args(["--print-address", "--nofork", "--nopidfile"])
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let mut direccion = String::new();
        BufReader::new(demonio.stdout.take().unwrap()).read_line(&mut direccion).unwrap();
        Some(Bus { demonio, direccion: direccion.trim().to_string(), casa })
    }

    fn conectar(&self) -> Connection {
        Builder::address(self.direccion.as_str()).unwrap().build().unwrap()
    }

    fn respaldo(&self) -> Proceso {
        let hijo = Command::new(env!("CARGO_BIN_EXE_gigishell-notif-respaldo"))
            .env_clear()
            .env("HOME", &self.casa)
            .env("DBUS_SESSION_BUS_ADDRESS", &self.direccion)
            .spawn()
            .unwrap();
        let pid = hijo.id();
        let (envio, fin) = mpsc::channel();
        thread::spawn(move || {
            let mut hijo = hijo;
            let _ = envio.send(hijo.wait().unwrap());
        });
        Proceso { pid, fin, terminado: false }
    }

    fn guardadas(&self) -> Vec<serde_json::Value> {
        let ruta = self.casa.join(".config/gigishell/notif-pendientes.json");
        match std::fs::read(ruta) {
            // El formato que lee AGS al volver: `{ version, notificaciones: [...] }`.
            Ok(bytes) => {
                let raiz: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
                assert_eq!(raiz["version"], 1);
                raiz["notificaciones"].as_array().unwrap().clone()
            }
            Err(_) => Vec::new(),
        }
    }
}

impl Drop for Bus {
    fn drop(&mut self) {
        let _ = self.demonio.kill();
        let _ = self.demonio.wait();
        let _ = std::fs::remove_dir_all(&self.casa);
    }
}

struct Proceso {
    pid: u32,
    fin: mpsc::Receiver<ExitStatus>,
    terminado: bool,
}

impl Proceso {
    fn salida(&mut self) -> ExitStatus {
        let estado = self.fin.recv_timeout(PLAZO).expect("el respaldo no ha salido");
        self.terminado = true;
        estado
    }
}

impl Drop for Proceso {
    fn drop(&mut self) {
        if !self.terminado && self.fin.try_recv().is_err() {
            let _ = Command::new("kill").arg(self.pid.to_string()).status();
        }
    }
}

/// Avisa cada vez que `NOMBRE` cambia de dueño: `true` al tomarlo, `false` al soltarlo.
fn vigilar(bus: &Bus) -> mpsc::Receiver<bool> {
    let dbus = DBusProxy::new(&bus.conectar()).unwrap();
    let cambios = dbus.receive_name_owner_changed_with_args(&[(0, NOMBRE)]).unwrap();
    let (envio, recibo) = mpsc::channel();
    thread::spawn(move || {
        for senal in cambios {
            let Ok(args) = senal.args() else { continue };
            if envio.send(args.new_owner().is_some()).is_err() {
                break;
            }
        }
    });
    recibo
}

fn avisar(proxy: &Proxy, app: &str, sustituye: u32, titulo: &str) -> u32 {
    let hints: HashMap<&str, Value> = HashMap::from([("urgency", Value::U8(2)), ("desktop-entry", Value::from("x"))]);
    proxy
        .call("Notify", &(app, sustituye, "icono", titulo, "cuerpo", vec!["a", "A"], hints, 5000_i32))
        .unwrap()
}

#[test]
fn guarda_lo_que_llega_y_se_retira_cuando_vuelve_ags() {
    let Some(bus) = Bus::nuevo("servir") else { return };
    let duenos = vigilar(&bus);
    let mut respaldo = bus.respaldo();
    assert!(duenos.recv_timeout(PLAZO).expect("no toma el nombre"));

    let cliente = bus.conectar();
    let proxy = Proxy::new(&cliente, NOMBRE, "/org/freedesktop/Notifications", NOMBRE).unwrap();
    let capacidades: Vec<String> = proxy.call("GetCapabilities", &()).unwrap();
    assert_eq!(capacidades, ["body"], "sin `actions`: ningún botón podría funcionar después");
    let info: (String, String, String, String) = proxy.call("GetServerInformation", &()).unwrap();
    assert_eq!((info.0.as_str(), info.3.as_str()), ("gigishell-notif-respaldo", "1.2"));

    let primero = avisar(&proxy, "Correo", 0, "uno");
    let segundo = avisar(&proxy, "Correo", 0, "dos");
    assert_ne!(primero, segundo);
    assert_eq!(avisar(&proxy, "Correo", primero, "uno corregido"), primero);
    // Un id que no es suyo (lo dio AGS antes de caer) no se reutiliza.
    assert_ne!(avisar(&proxy, "Chat", 9999, "tres"), 9999);

    let guardadas = bus.guardadas();
    assert_eq!(guardadas.len(), 3);
    let uno = guardadas.iter().find(|n| n["id"] == primero).unwrap();
    assert_eq!(uno["titulo"], "uno corregido");
    assert_eq!((&uno["app"], &uno["icono"], &uno["cuerpo"]), (&"Correo".into(), &"icono".into(), &"cuerpo".into()));
    assert_eq!((&uno["urgencia"], &uno["expira"]), (&2.into(), &5000.into()));
    assert!(uno["hora"].as_u64().unwrap() > 0);

    let mut cerradas = proxy.receive_signal("NotificationClosed").unwrap();
    let _: () = proxy.call("CloseNotification", &(segundo,)).unwrap();
    let (envio, recibo) = mpsc::channel();
    thread::spawn(move || {
        let aviso = cerradas.next().and_then(|m| m.body().deserialize::<(u32, u32)>().ok());
        let _ = envio.send(aviso);
    });
    assert_eq!(recibo.recv_timeout(PLAZO).unwrap(), Some((segundo, 3)));
    assert!(bus.guardadas().iter().all(|n| n["id"] != segundo));

    let ags = bus.conectar();
    ags.request_name(AGS).unwrap();
    assert!(!duenos.recv_timeout(PLAZO).expect("no suelta el nombre al volver AGS"));
    assert!(respaldo.salida().success());
    assert_eq!(bus.guardadas().len(), 2, "lo guardado sigue ahí para AGS");
}

#[test]
fn con_ags_en_marcha_no_toma_nada() {
    let Some(bus) = Bus::nuevo("con-ags") else { return };
    let ags = bus.conectar();
    ags.request_name(AGS).unwrap();
    let mut respaldo = bus.respaldo();
    assert!(respaldo.salida().success());
    let dbus = DBusProxy::new(&bus.conectar()).unwrap();
    assert!(!dbus.name_has_owner(NOMBRE.try_into().unwrap()).unwrap());
    assert!(bus.guardadas().is_empty());
}

#[test]
fn con_otro_demonio_de_notificaciones_sale_sin_quitarle_el_nombre() {
    let Some(bus) = Bus::nuevo("con-otro") else { return };
    let otro = bus.conectar();
    otro.request_name(NOMBRE).unwrap();
    // El código de salida no se fija aquí: hoy zbus devuelve error al pedir un nombre ocupado.
    bus.respaldo().salida();
    let dbus = DBusProxy::new(&bus.conectar()).unwrap();
    let dueno = dbus.get_name_owner(NOMBRE.try_into().unwrap()).unwrap();
    assert_eq!(dueno.as_str(), otro.unique_name().unwrap().as_str());
    assert!(bus.guardadas().is_empty());
}
