//! gigishell-eventd — monitor de eventos de seguridad de GiGiShell.
//!
//! Vigila el journal (sd-journal, en el hilo principal) y, en un hilo cada uno, archivos
//! críticos (inotify), unidades, SMART y el escáner de Descargas. Lo lanza el autostart de
//! Hyprland (`hypr/gigishell/autostart.lua`). Avisos con id `x-gigishell-event` y
//! agrupación en ráfaga.
//!
//! DOS procesos, a propósito: un SUPERVISOR mínimo y el TRABAJADOR que hace todo. Los
//! monitores van en hilos de un solo proceso, y un aborto en cualquiera (con `panic =
//! "abort"`, o un OOM) los tumba a todos. Quedarse sin vigilancia SIN SABERLO es el peor
//! fallo posible de este programa, así que el supervisor relanza al trabajador, avisa
//! de cada caída y, si cae en bucle, se rinde con un aviso crítico.
//!
//! Uso:
//!   gigishell-eventd              supervisor + trabajador, notificando
//!   gigishell-eventd --pedir <orden> <ruta o id>   le da una orden al antivirus del monitor
//!                                 en marcha (`cola.rs`)
//!   gigishell-eventd --simular    solo el trabajador, imprimiendo los avisos en vez de
//!                                 mandarlos y sin escribir estado en disco
//!   gigishell-eventd --version    imprimir la versión y salir (lo usa bin/preflight.sh)
//!   gigishell-eventd --stdin      leer líneas de stdin ("kernel: …" o "ident[pid]: …")
//!                                 en vez del journal; implica --simular

mod archivos;
mod clamav;
mod cola;
mod descargas;
mod journal;
mod motor;
mod notif;
mod reglas;
mod sistema;
mod sondeos;
mod virustotal;
mod xxh64;

use std::io::{BufRead, Write};
use std::os::unix::process::{CommandExt, ExitStatusExt};
use std::path::PathBuf;
use std::process::Command;
use std::time::{Duration, Instant};

use notif::{hilo, log, notificar, Salida};
use reglas::Monitor;
use sistema::{directorio_configuracion, home, Config, Real};

/// Caídas toleradas en la ventana antes de rendirse.
const CAIDAS_MAX: usize = 5;
const CAIDAS_VENTANA: Duration = Duration::from_secs(600);
const ESPERA_REINICIO: Duration = Duration::from_secs(5);

fn main() {
    // Antes que nada y con `args_os`: la ruta puede no ser UTF-8, y `args()` abortaría.
    let mut crudos = std::env::args_os().skip(1);
    if crudos.next().is_some_and(|a| a == "--pedir") {
        let (Some(orden), Some(dato), None) = (crudos.next(), crudos.next(), crudos.next()) else {
            log("uso: --pedir <orden> <ruta o identificador>");
            std::process::exit(2);
        };
        std::process::exit(cola::pedir(&orden, &dato));
    }
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|a| a == "--version") {
        let _ = writeln!(std::io::stdout(), "gigishell-eventd {}", env!("CARGO_PKG_VERSION"));
        return;
    }
    let tiene = |x: &str| args.iter().any(|a| a == x);
    if let Some(a) = args.iter().find(|a| !matches!(a.as_str(), "--stdin" | "--simular" | "--trabajador")) {
        log(&format!("argumento desconocido: {a}"));
        std::process::exit(2);
    }

    if tiene("--stdin") {
        let mut m = Monitor::new(config(), Real::default(), Salida::Simulado);
        let t = Instant::now();
        for linea in std::io::stdin().lock().lines().map_while(Result::ok) {
            m.procesar(linea.starts_with("kernel: "), &linea, t);
        }
        m.volcar(t, true);
        return;
    }
    if tiene("--simular") {
        trabajar(Salida::Simulado);
    }
    if tiene("--trabajador") {
        // El padre es SIEMPRE el supervisor: si muere, este no debe quedarse suelto.
        morir_con_el_padre();
        // Lanzado como /proc/self/exe, el kernel le pondría de nombre «exe»: se le da el
        // mismo que al supervisor para que `pkill -x gigishell-event` y `ps` lo encuentren.
        unsafe { libc::prctl(libc::PR_SET_NAME, c"gigishell-event".as_ptr()) };
        trabajar(Salida::Real);
    }

    instancia_unica();
    supervisar();
}

fn config() -> Config {
    Config::new(directorio_configuracion().join("gigishell/security.json"))
}

// ── Supervisor ────────────────────────────────────────────────────────────────

fn motivo(st: std::process::ExitStatus) -> String {
    match (st.code(), st.signal()) {
        (_, Some(9)) => "matado con SIGKILL, probablemente por falta de memoria".into(),
        (_, Some(6)) => "abortó por un error interno".into(),
        (_, Some(s)) => format!("señal {s}"),
        (Some(c), _) => format!("código {c}"),
        _ => "motivo desconocido".into(),
    }
}

fn supervisar() -> ! {
    let mut caidas: Vec<Instant> = vec![];
    loop {
        // /proc/self/exe y no la ruta del binario: `instalar.sh` sustituye el fichero
        // (unlink + nuevo), y la ruta vieja pasaría a ser "… (deleted)". Así el
        // relanzado es siempre el mismo código que el supervisor.
        let argv0 = std::env::args_os().next().unwrap_or_else(|| "gigishell-eventd".into());
        let resultado = Command::new("/proc/self/exe").arg0(argv0).arg("--trabajador").status();
        let razon = match resultado {
            Ok(st) => motivo(st),
            Err(e) => format!("no se pudo lanzar: {e}"),
        };
        let ahora = Instant::now();
        caidas.retain(|t| ahora.duration_since(*t) < CAIDAS_VENTANA);
        caidas.push(ahora);
        log(&format!("el trabajador terminó ({razon})"));

        if caidas.len() >= CAIDAS_MAX {
            notificar(Salida::Real, "monitor.fallo", "critical", "Monitor de seguridad inestable",
                &format!("gigishell-eventd se ha caído {} veces en 10 minutos (la última: {razon}) y se ha detenido: NO hay vigilancia de seguridad en esta sesión. Reinicia la sesión o relanza gigishell-eventd.", caidas.len()),
                0);
            std::process::exit(1);
        }
        notificar(Salida::Real, "monitor.fallo", "normal", "Monitor de seguridad reiniciado",
            &format!("gigishell-eventd se cerró inesperadamente ({razon}) y se ha relanzado. Los eventos de esos segundos pueden haberse perdido."),
            15000);
        std::thread::sleep(ESPERA_REINICIO);
    }
}

// ── Trabajador ────────────────────────────────────────────────────────────────

fn trabajar(salida: Salida) -> ! {
    // Los seguidores de eventos enganchan YA (journal con `-n 0` e inotify no guardan lo
    // pasado: llegar tarde sería una ventana ciega); los sondeos (unidades, SMART,
    // Descargas) se retrasan por dentro para apartarse del pico de arranque.
    hilo("archivos", move || archivos::correr(salida));
    hilo("unidades", move || sondeos::unidades(salida));
    hilo("smart", move || sondeos::smart(salida));
    cola::iniciar(salida);
    hilo("descargas", move || descargas::correr(salida));

    let mut m = Monitor::new(config(), Real::default(), salida);
    // Si el journal falla, el proceso NO sale: se llevaría por delante los hilos de
    // archivos y sondeos, que no dependen de él. Pero tampoco se calla: sin journal no
    // hay avisos de OOM, sudo, SSH ni errores de disco, y eso tiene que saberse.
    if let Err(e) = seguir_journal(&mut m) {
        log(&e);
        notificar(salida, "monitor.fallo", "critical", "Monitor de seguridad sin journal",
            &format!("No se puede leer el journal ({e}): los avisos de kernel y sistema (OOM, sudo, SSH, errores de disco…) están desactivados. El resto sigue funcionando."),
            0);
    }
    loop {
        std::thread::park();
    }
}

fn seguir_journal(m: &mut Monitor<Real>) -> Result<(), String> {
    let mut j = journal::Journal::abrir()?;
    loop {
        while let Some(e) = j.siguiente()? {
            m.procesar(e.kernel, &e.linea, Instant::now());
        }
        m.volcar(Instant::now(), false);
        // Sin nada encolado se espera sin plazo: en reposo, 0 % de CPU y ningún timer.
        let plazo = m.plazo(Instant::now()).map(|d| d.as_micros().max(1) as u64);
        j.esperar(plazo)?;
    }
}

// ── Proceso ───────────────────────────────────────────────────────────────────

/// Una sola instancia por usuario, y la NUEVA gana: relanzarlo (tras
/// editar algo, o un `hyprctl reload full-reset` que re-ejecuta el autostart) sustituye
/// a la que corría en vez de duplicar todos los avisos. El cerrojo es un `flock` sobre
/// un fichero con el pid del supervisor: si otro lo tiene, se le manda SIGTERM (su
/// trabajador muere con él) y se espera a que lo suelte — el kernel lo libera al morir
/// el proceso, sin ficheros rancios.
fn instancia_unica() {
    use std::io::{Read, Seek};
    use std::os::fd::AsRawFd;
    let dir = std::env::var_os("XDG_RUNTIME_DIR")
        .map(PathBuf::from)
        .filter(|d| d.is_dir())
        .unwrap_or_else(|| home().join(".cache/gigishell"));
    let _ = std::fs::create_dir_all(&dir);
    let ruta = dir.join("gigishell-eventd.pid");
    let Ok(mut f) = std::fs::OpenOptions::new().read(true).write(true).create(true).truncate(false).open(&ruta) else {
        return; // sin cerrojo se corre igual: peor duplicar que no vigilar
    };
    let fd = f.as_raw_fd();
    if unsafe { libc::flock(fd, libc::LOCK_EX | libc::LOCK_NB) } != 0 {
        let mut s = String::new();
        let _ = f.read_to_string(&mut s);
        if let Ok(pid) = s.trim().parse::<i32>() {
            if pid > 1 && pid != std::process::id() as i32 {
                unsafe { libc::kill(pid, libc::SIGTERM) };
            }
        }
        unsafe { libc::flock(fd, libc::LOCK_EX) };
    }
    let _ = f.set_len(0);
    let _ = f.rewind();
    let _ = write!(f, "{}", std::process::id());
    // El descriptor se queda abierto (y con él el cerrojo) toda la vida del proceso.
    std::mem::forget(f);
}

/// Morir cuando muera el padre (PR_SET_PDEATHSIG). Solo lo pide el trabajador respecto a
/// su supervisor: el supervisor no, porque su padre (el `sh -c` del autostart, un
/// `setsid`) puede morir en cualquier momento sin que eso signifique nada. Si el padre ya
/// había muerto antes de pedirlo, se sale.
fn morir_con_el_padre() {
    unsafe {
        let padre = libc::getppid();
        libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM);
        if libc::getppid() != padre {
            std::process::exit(0);
        }
    }
}
