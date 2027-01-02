//! Consultas al sistema que usan las reglas: config de Ajustes > Seguridad, ventana de
//! actualización de paquetes, sesión desincronizada con los drivers y clasificación de
//! discos. Todo sin forks salvo `modinfo`, que se paga como mucho una vez por minuto.

#[cfg(test)]
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant, SystemTime};

// ── security.json ─────────────────────────────────────────────────────────────

/// Claves de security.json que se entienden. Solo un `false` explícito desactiva; ausente o
/// fichero ilegible = todo encendido.
pub const CLAVES: &[&str] = &[
    "oomKiller", "kernelPanic", "hungTask", "hwErrors", "kernelModules", "cpuThrottling",
    "diskError", "diskHealth", "gpuError", "serviceFailure", "serviceHealth", "sudoAuth",
    "privEsc", "ssh", "appCrash", "fileIntegrity", "downloadScan", "sandboxLaunch",
];

/// Ajustes con recarga en caliente: se revisa el mtime como mucho una vez por segundo,
/// así que un cambio desde Ajustes surte efecto sin relanzar nada.
pub struct Config {
    ruta: PathBuf,
    apagadas: Vec<String>,
    mtime: Option<SystemTime>,
    revisado: Option<Instant>,
}

impl Config {
    pub fn new(ruta: PathBuf) -> Self {
        let mut c = Config { ruta, apagadas: vec![], mtime: None, revisado: None };
        c.recargar(Instant::now());
        c
    }

    pub fn activo(&self, clave: &str) -> bool {
        !self.apagadas.iter().any(|k| k == clave)
    }

    pub fn recargar(&mut self, ahora: Instant) {
        if self.revisado.is_some_and(|t| ahora.duration_since(t) < Duration::from_secs(1)) {
            return;
        }
        self.revisado = Some(ahora);
        let mtime = fs::metadata(&self.ruta).and_then(|m| m.modified()).ok();
        if mtime == self.mtime && self.mtime.is_some() {
            return;
        }
        self.mtime = mtime;
        self.apagadas = fs::read_to_string(&self.ruta)
            .ok()
            .map(|s| apagadas_de(&s))
            .unwrap_or_default();
    }
}

pub fn apagadas_de(json: &str) -> Vec<String> {
    let Ok(serde_json::Value::Object(m)) = serde_json::from_str(json) else {
        return vec![];
    };
    m.into_iter()
        .filter(|(k, v)| v == &serde_json::Value::Bool(false) && CLAVES.contains(&k.as_str()))
        .map(|(k, _)| k)
        .collect()
}

// ── Puerta de juego / ahorro (port de lib/gaming-gate.sh) ─────────────────────
//
// Solo la usan los SONDEOS (unidades, SMART): congelar a los
// seguidores de eventos abriría una ventana ciega y no ahorraría nada. Fail-open: sin
// estado legible, o con el AGS que lo escribió muerto (`pid`), se trabaja.

const GRACIA_FOCO: u64 = 300;
const POLL_PUERTA: Duration = Duration::from_secs(10);
const REANUDAR: Duration = Duration::from_secs(5);

/// ¿Está `prog` en el PATH? (`command -v` sin shell.)
pub fn en_path(prog: &str) -> bool {
    std::env::var_os("PATH").is_some_and(|p| std::env::split_paths(&p).any(|d| d.join(prog).is_file()))
}

pub fn home() -> PathBuf {
    std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default()
}

fn leer_json(ruta: &Path) -> Option<serde_json::Value> {
    serde_json::from_str(&fs::read_to_string(ruta).ok()?).ok()
}

fn directorio_usuario(variable: &str, defecto: &str) -> PathBuf {
    std::env::var_os(variable)
        .map(PathBuf::from)
        .filter(|ruta| ruta.is_absolute())
        .unwrap_or_else(|| home().join(defecto))
}

pub fn directorio_configuracion() -> PathBuf {
    directorio_usuario("XDG_CONFIG_HOME", ".config")
}

pub fn script_hypr(nombre: &str) -> PathBuf {
    std::env::var_os("GIGISHELL_HYPR_DIR")
        .map(PathBuf::from)
        .filter(|ruta| ruta.is_absolute())
        .unwrap_or_else(|| directorio_configuracion().join("hypr"))
        .join("scripts")
        .join(nombre)
}

pub fn cache_gigishell() -> PathBuf {
    directorio_usuario("XDG_CACHE_HOME", ".cache").join("gigishell")
}

fn leer_estado_sesion() -> Option<serde_json::Value> {
    leer_json(&directorio_configuracion().join("gigishell/runtime-state.json"))
}

/// Guarda compartida: un JSON abandonado por AGS no debe pausar mantenimiento.
fn estado_sesion_vigente(estado: &serde_json::Value) -> bool {
    estado.get("pid").and_then(|v| v.as_u64())
        .is_some_and(|pid| Path::new("/proc").join(pid.to_string()).exists())
}

fn hay_juegos_en(estado: &serde_json::Value) -> bool {
    estado_sesion_vigente(estado)
        && estado.get("gaming") == Some(&serde_json::Value::Bool(true))
}

/// Juego abierto, independientemente del foco, la gracia y gamingFreeze.
/// Sin fichero utilizable o con AGS muerto devuelve false.
pub fn hay_juegos_abiertos() -> bool {
    leer_estado_sesion().is_some_and(|estado| hay_juegos_en(&estado))
}

/// `Some(espera)` si ahora toca congelar; la espera alarga el sondeo hasta que vence
/// la gracia de foco, para no despertar cada 10 s con un juego aparcado.
pub fn congelar_ahora(estado: &serde_json::Value, congelar_al_jugar: bool, ahora_epoch: u64) -> Option<Duration> {
    if !estado_sesion_vigente(estado) {
        return None;
    }
    let es = |k: &str| estado.get(k) == Some(&serde_json::Value::Bool(true));
    if es("gaming") && congelar_al_jugar {
        let ultimo = estado.get("lastGameFocus").and_then(|v| v.as_u64());
        let jugando = es("gameFocused")
            || ultimo.is_some_and(|l| l == 0 || ahora_epoch.saturating_sub(l) < GRACIA_FOCO);
        if jugando {
            let mut espera = POLL_PUERTA;
            if let (false, Some(l)) = (es("gameFocused"), ultimo.filter(|l| *l > 0)) {
                let restante = Duration::from_secs((l + GRACIA_FOCO).saturating_sub(ahora_epoch));
                espera = espera.max(restante);
            }
            return Some(espera);
        }
    }
    es("powerSaveFreeze").then_some(POLL_PUERTA)
}

fn congelar_segun_disco() -> Option<Duration> {
    let h = directorio_configuracion().join("gigishell");
    let estado = leer_estado_sesion()?;
    // Solo un `false` explícito apaga la congelación al jugar.
    let al_jugar = leer_json(&h.join("preferences.json"))
        .and_then(|p| p.get("gamingFreeze").cloned())
        != Some(serde_json::Value::Bool(false));
    let ahora = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    congelar_ahora(&estado, al_jugar, ahora)
}

/// Retiene (no salta) hasta que no haya juego ni ahorro pidiendo congelar.
pub fn esperar_puerta() {
    let Some(mut espera) = congelar_segun_disco() else { return };
    loop {
        std::thread::sleep(espera);
        match congelar_segun_disco() {
            Some(e) => espera = e,
            None => break,
        }
    }
    std::thread::sleep(REANUDAR);
}

// ── Entorno que consultan las reglas (abstraído para los tests) ───────────────

pub trait Entorno {
    /// ¿Hay (o acaba de haber) una transacción de paquetes? Ver pkg_tx_activa.
    fn pkg_tx_activa(&mut self) -> bool;
    /// ¿Los drivers cargados difieren de los instalados? Ver pkg_sesion_desincronizada.
    fn sesion_desincronizada(&mut self) -> bool;
    /// Partición → disco padre (sdb1→sdb).
    fn disco_base(&self, dev: &str) -> String;
    /// ¿Disco interno presente y no extraíble?
    fn disco_interno(&self, base: &str) -> bool;
    /// ¿Los volcados van a systemd-coredump? Entonces él ya avisa de todo crash y la
    /// línea `segfault` del kernel sobra.
    fn coredump_systemd(&self) -> bool;
    /// Nombre del ejecutable de un proceso (sin truncar a 15 como `comm`).
    fn nombre_exe(&self, pid: u32) -> Option<String>;
    /// UID con el que corre el monitor (el usuario de la sesión).
    fn uid(&self) -> u32;
}

const PKG_LOCKS: &[&str] = &["/var/lib/pacman/db.lck"];
/// Nombres (comm, 15 caracteres como mucho) de gestores cuyo lock no sirve con `-e`.
const PKG_PROCS: &[&str] = &[
    "apt", "apt-get", "aptitude", "dpkg", "unattended-upgr", "dnf", "dnf5", "zypper", "rpm",
];
/// Quienes pueden tener tomado el lock de pacman. No entran en `PKG_PROCS`: un `pacman -Q`
/// no es una transacción, y aquí solo se pregunta si un lock antiguo sigue teniendo dueño.
const PKG_GESTORES: &[&str] = &[
    "pacman", "yay", "paru", "pikaur", "trizen", "aura", "pakku", "pamac-daemon", "pamac",
    "shelly", "octopi", "packagekitd",
];
/// Edad a partir de la cual un lock sin ningún gestor vivo se da por huérfano. Es lo que
/// tarda en recuperarse la vigilancia si pacman cae sin reiniciar.
const LOCK_ANTIGUO: Duration = Duration::from_secs(3600);
/// Holgura contra ajustes del reloj en los primeros segundos del arranque.
const LOCK_MARGEN_ARRANQUE: Duration = Duration::from_secs(60);
pub const PKG_GRACIA: Duration = Duration::from_secs(90);
const DESYNC_TTL: Duration = Duration::from_secs(60);

/// ¿Este `db.lck` corresponde a una transacción de verdad? Si pacman cae, el fichero se
/// queda, y mientras exista todo lo de /etc se trataba como actualización, en silencio y
/// para siempre. Anterior al arranque es huérfano seguro: nada sobrevive a un reinicio.
/// De esta sesión y reciente se le cree. De esta sesión y antiguo, solo si hay gestor
/// vivo: el `pacman -Syu` que lleva horas esperando en «¿Continuar?» sigue siendo válido.
fn lock_vigente(mtime: SystemTime, ahora: SystemTime, arranque: Option<SystemTime>, gestor_vivo: impl FnOnce() -> bool) -> bool {
    if arranque.is_some_and(|a| mtime + LOCK_MARGEN_ARRANQUE < a) {
        return false;
    }
    if ahora.duration_since(mtime).unwrap_or(Duration::ZERO) < LOCK_ANTIGUO {
        return true;
    }
    gestor_vivo()
}

/// Hora de arranque (`btime` de /proc/stat). Se mantiene estable al suspender.
fn arranque() -> Option<SystemTime> {
    let stat = fs::read_to_string("/proc/stat").ok()?;
    let seg = stat.lines().find_map(|l| l.strip_prefix("btime "))?.trim().parse().ok()?;
    Some(SystemTime::UNIX_EPOCH + Duration::from_secs(seg))
}

#[derive(Default)]
pub struct Real {
    pkg_hasta: Option<Instant>,
    procs_ts: Option<Instant>,
    procs_res: bool,
    gestor_ts: Option<Instant>,
    gestor_res: bool,
    desync: Option<bool>,
    desync_ts: Option<Instant>,
}

impl Real {
    fn lock_en_uso(&mut self, lock: &Path, ahora: Instant) -> bool {
        let Ok(meta) = fs::metadata(lock) else { return false };
        let Ok(mtime) = meta.modified() else { return true };
        lock_vigente(mtime, SystemTime::now(), arranque(), || {
            // Mismo límite que `PKG_PROCS`: recorrer /proc no se paga por evento.
            if self.gestor_ts.is_none_or(|t| ahora.duration_since(t) >= Duration::from_secs(2)) {
                self.gestor_ts = Some(ahora);
                self.gestor_res = hay_proceso(PKG_GESTORES);
            }
            self.gestor_res
        })
    }
}

impl Entorno for Real {
    fn pkg_tx_activa(&mut self) -> bool {
        let ahora = Instant::now();
        let mut activa = PKG_LOCKS.iter().any(|l| self.lock_en_uso(Path::new(l), ahora));
        if !activa {
            // Sustituye al `pgrep -x` limitado a una vez cada 2 s: leer /proc/*/comm.
            if self.procs_ts.is_none_or(|t| ahora.duration_since(t) >= Duration::from_secs(2)) {
                self.procs_ts = Some(ahora);
                self.procs_res = hay_proceso(PKG_PROCS);
            }
            activa = self.procs_res;
        }
        if activa {
            self.pkg_hasta = Some(ahora + PKG_GRACIA);
            return true;
        }
        self.pkg_hasta.is_some_and(|h| ahora < h)
    }

    fn sesion_desincronizada(&mut self) -> bool {
        // Una vez positiva no se vuelve a mirar: sin reiniciar no deja de ser cierto.
        if self.desync == Some(true) {
            return true;
        }
        let ahora = Instant::now();
        if self.desync.is_none() || self.desync_ts.is_none_or(|t| ahora.duration_since(t) >= DESYNC_TTL) {
            self.desync_ts = Some(ahora);
            self.desync = Some(calcular_desync());
        }
        self.desync == Some(true)
    }

    fn disco_base(&self, dev: &str) -> String {
        disco_base_en(Path::new("/sys"), dev)
    }

    fn disco_interno(&self, base: &str) -> bool {
        if base.is_empty() {
            return false;
        }
        let dir = Path::new("/sys/block").join(base);
        if !dir.exists() {
            return false; // arrancado en caliente: rastro de escrituras, no disco enfermo
        }
        fs::read_to_string(dir.join("removable")).map(|s| s.trim() != "1").unwrap_or(true)
    }

    fn coredump_systemd(&self) -> bool {
        // Se lee en cada segfault (raro) y no se cachea: el patrón puede cambiar en caliente.
        fs::read_to_string("/proc/sys/kernel/core_pattern")
            .is_ok_and(|p| p.starts_with('|') && p.contains("systemd-coredump"))
    }

    fn nombre_exe(&self, pid: u32) -> Option<String> {
        let ruta = fs::read_link(format!("/proc/{pid}/exe")).ok()?;
        let nombre = ruta.file_name()?.to_str()?;
        // Un binario reemplazado tras arrancar (actualización) sale como «x (deleted)».
        Some(nombre.strip_suffix(" (deleted)").unwrap_or(nombre).to_string())
    }

    fn uid(&self) -> u32 {
        unsafe { libc::getuid() }
    }
}

fn hay_proceso(nombres: &[&str]) -> bool {
    let Ok(dir) = fs::read_dir("/proc") else { return false };
    dir.flatten().any(|e| {
        e.file_name().to_str().is_some_and(|n| n.bytes().all(|b| b.is_ascii_digit()))
            && fs::read_to_string(e.path().join("comm"))
                .is_ok_and(|c| nombres.contains(&c.trim_end()))
    })
}

fn calcular_desync() -> bool {
    let rel = fs::read_to_string("/proc/sys/kernel/osrelease").unwrap_or_default();
    if !Path::new("/usr/lib/modules").join(rel.trim()).is_dir() {
        return true;
    }
    let Ok(ejecutando) = fs::read_to_string("/sys/module/nvidia/version") else {
        return false; // sin nvidia cargado no se inventa un desajuste
    };
    let disco = Command::new("modinfo")
        .args(["-F", "version", "nvidia"])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default();
    !disco.is_empty() && disco != ejecutando.trim()
}

/// Si el nodo existe se resuelve por sysfs; si ya desapareció (el caso que importa:
/// un pendrive arrancado) se recorta el sufijo de partición a mano.
pub fn disco_base_en(sys: &Path, d: &str) -> String {
    if d.is_empty() {
        return String::new();
    }
    if sys.join("block").join(d).exists() {
        return d.to_string();
    }
    let clase = sys.join("class/block").join(d);
    if let Ok(real) = fs::canonicalize(clase.join("..")) {
        if let Some(p) = real.file_name().and_then(|n| n.to_str()) {
            if sys.join("block").join(p).exists() {
                return p.to_string();
            }
        }
    }
    if ["nvme", "mmcblk", "loop"].iter().any(|p| d.starts_with(p)) {
        // ${d%p[0-9]*}: quita la ÚLTIMA "p<dígito>…"
        match d.rfind('p').filter(|&i| d[i + 1..].starts_with(|c: char| c.is_ascii_digit())) {
            Some(i) => d[..i].to_string(),
            None => d.to_string(),
        }
    } else {
        // ${d%%[0-9]*}: corta en el PRIMER dígito
        d.split(|c: char| c.is_ascii_digit()).next().unwrap_or("").to_string()
    }
}

/// Entorno de mentira para los tests de reglas.
#[cfg(test)]
#[derive(Default)]
pub struct Falso {
    pub tx: bool,
    pub desync: bool,
    pub internos: HashMap<String, bool>,
    pub coredump_systemd: bool,
    pub exes: HashMap<u32, String>,
}

#[cfg(test)]
impl Entorno for Falso {
    fn pkg_tx_activa(&mut self) -> bool {
        self.tx
    }
    fn sesion_desincronizada(&mut self) -> bool {
        self.desync
    }
    fn disco_base(&self, dev: &str) -> String {
        disco_base_en(Path::new("/nonexistent"), dev)
    }
    fn disco_interno(&self, base: &str) -> bool {
        self.internos.get(base).copied().unwrap_or(false)
    }
    fn coredump_systemd(&self) -> bool {
        self.coredump_systemd
    }
    fn nombre_exe(&self, pid: u32) -> Option<String> {
        self.exes.get(&pid).cloned()
    }
    fn uid(&self) -> u32 {
        1000
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lock_de_pacman() {
        let t = SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000);
        let hora = Duration::from_secs(3600);
        let boot = Some(t);
        // Reciente: se le cree sin mirar procesos.
        assert!(lock_vigente(t + hora, t + hora * 2 - Duration::from_secs(1), boot, || panic!()));
        // Antiguo: decide si hay gestor vivo.
        assert!(lock_vigente(t + hora, t + hora * 5, boot, || true));
        assert!(!lock_vigente(t + hora, t + hora * 5, boot, || false));
        // Anterior al arranque: huérfano, aunque haya un gestor (otra transacción no puede
        // tenerlo: pacman se negaría a arrancar con él puesto).
        assert!(!lock_vigente(t - hora, t, boot, || true));
        // Dentro de la holgura del arranque, y sin poder leer el arranque: no se descarta.
        assert!(lock_vigente(t - Duration::from_secs(30), t, boot, || panic!()));
        assert!(lock_vigente(t, t, None, || panic!()));
        // Reloj atrasado respecto al fichero: como reciente.
        assert!(lock_vigente(t + hora, t, boot, || panic!()));
    }

    #[test]
    fn arranque_real_es_pasado() {
        assert!(arranque().unwrap() < SystemTime::now());
    }

    #[test]
    fn base_textual() {
        let s = Path::new("/nonexistent");
        assert_eq!(disco_base_en(s, "sdb1"), "sdb");
        assert_eq!(disco_base_en(s, "sdb"), "sdb");
        assert_eq!(disco_base_en(s, "nvme0n1p2"), "nvme0n1");
        assert_eq!(disco_base_en(s, "mmcblk0p1"), "mmcblk0");
        assert_eq!(disco_base_en(s, "nvme0n1"), "nvme0n1");
    }

    #[test]
    fn puerta_de_juego() {
        let yo = std::process::id();
        let e = |j: &str| serde_json::from_str::<serde_json::Value>(&j.replace("PID", &yo.to_string())).unwrap();
        let t = 10_000;
        // Jugando con foco → congela.
        assert!(congelar_ahora(&e(r#"{"pid":PID,"gaming":true,"gameFocused":true}"#), true, t).is_some());
        // Interruptor gamingFreeze apagado → no.
        assert!(congelar_ahora(&e(r#"{"pid":PID,"gaming":true,"gameFocused":true}"#), false, t).is_none());
        // Juego aparcado hace más de 5 min → a trabajar.
        assert!(congelar_ahora(&e(r#"{"pid":PID,"gaming":true,"lastGameFocus":9000}"#), true, t).is_none());
        // Aparcado hace 100 s → congela y espera lo que falta de gracia (200 s).
        assert_eq!(congelar_ahora(&e(r#"{"pid":PID,"gaming":true,"lastGameFocus":9900}"#), true, t), Some(Duration::from_secs(200)));
        // Foco aún sin sellar → como jugando; sin claves de foco → no congela (igual que gaming-gate.sh).
        assert!(congelar_ahora(&e(r#"{"pid":PID,"gaming":true,"lastGameFocus":0}"#), true, t).is_some());
        assert!(congelar_ahora(&e(r#"{"pid":PID,"gaming":true}"#), true, t).is_none());
        // Ahorro, aunque gamingFreeze esté apagado.
        assert!(congelar_ahora(&e(r#"{"pid":PID,"powerSaveFreeze":true}"#), false, t).is_some());
        // AGS muerto → fail-open.
        assert!(congelar_ahora(&e(r#"{"pid":999999999,"gaming":true,"gameFocused":true}"#), true, t).is_none());
    }

    #[test]
    fn juego_abierto_no_depende_de_foco_pero_si_de_ags_vivo() {
        let estado = serde_json::json!({
            "pid": std::process::id(), "gaming": true,
            "gameFocused": false, "lastGameFocus": 1,
        });
        assert!(hay_juegos_en(&estado));
        assert!(congelar_ahora(&estado, true, 10_000).is_none());
        for cambio in [
            serde_json::json!({"pid": 999999999, "gaming": true}),
            serde_json::json!({"gaming": true}),
            serde_json::json!({"pid": std::process::id(), "gaming": false}),
            serde_json::json!({"pid": std::process::id(), "gaming": "true"}),
            serde_json::Value::Null,
        ] {
            assert!(!hay_juegos_en(&cambio));
        }
    }

    #[test]
    fn config_solo_false_explicito() {
        let a = apagadas_de(r#"{"ssh": false, "sudoAuth": true, "inventada": false, "gpuError": "false"}"#);
        assert_eq!(a, vec!["ssh".to_string()]);
        assert!(apagadas_de("{corrupto").is_empty());
    }
}
