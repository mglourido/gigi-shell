//! El motor de análisis: pregunta antes a VirusTotal (`virustotal.rs`) y, con lo que no resuelva, lanza `clamscan`, vigila cada fichero mientras corre y parte los ZIP
//! grandes en tandas. Lo usan el escáner de Descargas y los análisis forzados.
//!
//! - **Uno a la vez** (`TURNO`): cada `clamscan` retiene ~1 GB de RAM.
//! - **Pausar es matar**, no congelar: un proceso congelado conservaría ese GB. Lo que ya dio
//!   resultado cuenta, y un ZIP por tandas retoma la que estaba a medias (`AVANCES`).
//! - **Solo cuenta lo que trae su línea de resultado**, acabe como acabe el proceso.

use std::collections::{HashMap, HashSet};
use std::ffi::OsString;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::os::unix::fs::MetadataExt;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc::{channel, RecvTimeoutError};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use crate::clamav::{error_de_firmas, interpretar, Motivo, Veredicto, OPCIONES, TOPE_FICHERO};
use crate::notif::{log, recortar};
use crate::sistema::{en_path, home};

/// Lo que se descomprime de cada vez. En disco, no en /tmp: suele ser RAM.
const TANDA: u64 = 1024 * 1024 * 1024;
/// Disco que se deja libre además de la tanda.
const MARGEN_DISCO: u64 = 2 * 1024 * 1024 * 1024;
/// Margen para cargar las firmas, que cae en el tiempo del primer fichero. Con prioridad
/// mínima y el equipo ocupado puede pasar de los ~5 s medidos.
const MARGEN_CARGA: Duration = Duration::from_secs(120);

static TURNO: Mutex<()> = Mutex::new(());
static AVANCES: LazyLock<Mutex<HashMap<PathBuf, Avance>>> = LazyLock::new(Default::default);

/// Quien pide el análisis: decide cuándo parar y se entera de cómo va.
pub trait Control: Sync {
    /// Parar ya y soltar la RAM (pausa, trabajo cancelado).
    fn corte(&self) -> bool;
    /// ¿Han cancelado este fichero?
    fn cancelado(&self, ruta: &Path) -> bool;
    /// Tiempo máximo por fichero, con todas sus tandas. `None`: sin tope total.
    fn tope(&self) -> Option<Duration>;
    fn empieza(&self, ruta: &Path);
    fn termina(&self, ruta: &Path, tam: u64);
    fn tanda(&self, ruta: &Path, n: usize, total: usize, hechos: u64);
    /// ¿Se puede cargar la base de firmas? Se mira tras VirusTotal, que no la necesita.
    fn hay_ram(&self) -> bool {
        true
    }
    /// Un fichero analizado de verdad: para aprender la velocidad del equipo.
    fn medida(&self, ruta: &Path, tam: u64, tiempo: Duration, primero: bool);
}

/// Qué antivirus la encontró.
#[derive(Clone, Debug, PartialEq)]
pub enum Origen {
    ClamAV,
    VirusTotal { detectan: u64, motores: u64, sha256: String },
}

impl std::fmt::Display for Origen {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        match self {
            Origen::ClamAV => f.write_str("ClamAV"),
            Origen::VirusTotal { detectan, motores, .. } => write!(f, "VirusTotal, {detectan} de {motores} motores"),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Amenaza {
    pub ruta: PathBuf,
    /// Fichero dentro del ZIP, si se analizó por tandas.
    pub interno: Option<String>,
    pub firma: String,
    pub origen: Origen,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Incierto {
    pub motivo: Motivo,
    /// ZIP por tandas: cuántos ficheros suyos no se pudieron mirar. El resto, sí.
    pub parcial: Option<usize>,
}

impl From<Motivo> for Incierto {
    fn from(motivo: Motivo) -> Self {
        Incierto { motivo, parcial: None }
    }
}

/// Lo que se sabe de cada fichero del lote. El que no sale en `hechos`, `inciertos` ni
/// `fallidos` está pendiente: hubo un corte, o falló el motor entero.
#[derive(Default)]
pub struct Analisis {
    /// Analizados de verdad, con amenaza o sin ella.
    pub hechos: HashSet<PathBuf>,
    pub amenazas: Vec<Amenaza>,
    /// Cuántos de `hechos` resolvió VirusTotal; el resto, ClamAV.
    pub por_virustotal: usize,
    pub inciertos: HashMap<PathBuf, Incierto>,
    /// `corte()` lo detuvo: el resto se retoma después.
    pub cortado: bool,
    pub sin_firmas: bool,
    /// Fallaron por su cuenta (ilegibles, error del motor con ellos): gastan reintentos. Lo
    /// pendiente no: agotárselos lo dejaría sin analizar por algo ajeno.
    pub fallidos: Vec<PathBuf>,
}

/// 30 s, más lo que pese y lo que lleve dentro: un ZIP de 1 MB con 10 500 ficheros tarda ~47 s.
pub fn limite(tam: u64, entradas: usize, tope: Option<Duration>) -> Duration {
    let l = Duration::from_millis(30_000 + tam / 1_000_000 * 600 + entradas as u64 * 10);
    tope.map_or(l, |t| l.min(t))
}

pub fn motor_disponible() -> Vec<String> {
    if en_path("clamscan") {
        OPCIONES.map(String::from).to_vec()
    } else if en_path("clamdscan") {
        ["clamdscan", "--fdpass", "--no-summary"].map(String::from).to_vec()
    } else {
        vec![]
    }
}

/// Este hilo y lo que lance, con la prioridad más baja de CPU y disco.
pub fn prioridad_minima() {
    unsafe {
        let tid = libc::gettid() as libc::id_t;
        libc::setpriority(libc::PRIO_PROCESS, tid, 19);
        // IOPRIO_WHO_PROCESS = 1, IOPRIO_CLASS_IDLE = 3 << 13
        libc::syscall(libc::SYS_ioprio_set, 1, tid, 3 << 13);
    }
}

/// $XDG_RUNTIME_DIR (0700 y nuestro), no /tmp con un nombre predecible: otro usuario podría
/// crear antes el fichero y, con `protected_regular`, no se podría escribir nunca.
pub fn carpeta_privada() -> PathBuf {
    std::env::var_os("XDG_RUNTIME_DIR")
        .map(PathBuf::from)
        .filter(|d| d.is_dir())
        .unwrap_or_else(|| home().join(".cache/gigishell"))
}

fn carpeta_tandas() -> PathBuf {
    home().join(".cache/gigishell/antivirus-tandas")
}

/// Lo que dejara un corte de luz o un `kill` a mitad de una tanda.
pub fn limpiar_restos() {
    let _ = fs::remove_dir_all(carpeta_tandas());
}

/// Analiza el lote. Corre en su propio hilo porque la prioridad se hereda, y desde el de
/// quien llama se lanzan también cosas del usuario («Lanzar aislado»).
pub fn analizar(lote: &[(PathBuf, u64)], tandas: bool, ctrl: &dyn Control) -> Analisis {
    let trabajo = || {
        prioridad_minima();
        let mut a = crate::virustotal::consultar(lote, ctrl);
        let resto: Vec<_> = lote.iter().filter(|(f, _)| !a.hechos.contains(f)).cloned().collect();
        if resto.is_empty() || a.cortado || !ctrl.hay_ram() {
            return a;
        }
        let _turno = TURNO.lock();
        analizar_con_turno(&resto, tandas, ctrl, &mut a);
        a
    };
    std::thread::scope(|s| {
        match std::thread::Builder::new().name("clamav".into()).spawn_scoped(s, trabajo) {
            Ok(h) => h.join().unwrap_or_default(),
            Err(_) => Analisis::default(),
        }
    })
}

fn analizar_con_turno(lote: &[(PathBuf, u64)], tandas: bool, ctrl: &dyn Control, a: &mut Analisis) {
    let (por_tandas, mut resto): (Vec<_>, Vec<_>) = lote
        .iter()
        .cloned()
        .partition(|(f, tam)| tandas && abrir_zip(f, *tam).is_some_and(|mut z| *tam > TOPE_FICHERO || peso_abierto(&mut z) > TANDA));
    while !resto.is_empty() {
        let p = pasada(&resto, None, ctrl);
        let fin = p.fin;
        for (ruta, v) in p.resultados {
            match v {
                Veredicto::Limpio => {}
                Veredicto::Amenaza(firma) => a.amenazas.push(Amenaza { ruta: ruta.clone(), interno: None, firma, origen: Origen::ClamAV }),
                Veredicto::SinAnalizar(m) => {
                    a.inciertos.insert(ruta, m.into());
                    continue;
                }
            }
            a.hechos.insert(ruta);
        }
        match fin {
            // Solo sobraba ese fichero: se sigue con los demás.
            Fin::Apartado(ruta, motivo) => {
                a.inciertos.insert(ruta, motivo.into());
                resto.retain(|(f, _)| !a.hechos.contains(f) && !a.inciertos.contains_key(f));
                continue;
            }
            Fin::Cortado => a.cortado = true,
            Fin::SinFirmas => a.sin_firmas = true,
            Fin::Acabado => {
                a.fallidos.extend(resto.drain(..).map(|(f, _)| f).filter(|f| !a.hechos.contains(f) && !a.inciertos.contains_key(f)));
            }
            Fin::Roto => {}
        }
        break;
    }
    for (ruta, tam) in por_tandas {
        if a.cortado || a.sin_firmas {
            break;
        }
        analizar_por_tandas(&ruta, tam, ctrl, a);
    }
}

// ── Una pasada de clamscan ────────────────────────────────────────────────────

enum Fin {
    /// Terminó solo. Lo que no tenga resultado falló por su cuenta.
    Acabado,
    /// Se mató por un solo fichero (tiempo, cancelado): hay que seguir con los demás.
    Apartado(PathBuf, Motivo),
    Cortado,
    SinFirmas,
    /// No se pudo lanzar, o murió por una señal (el OOM-killer).
    Roto,
}

struct Pasada {
    resultados: Vec<(PathBuf, Veredicto)>,
    fin: Fin,
}

/// `contenedor`: el ZIP del que salen los ficheros, que es de lo que se informa.
fn pasada(lote: &[(PathBuf, u64)], contenedor: Option<&Path>, ctrl: &dyn Control) -> Pasada {
    let mut p = Pasada { resultados: vec![], fin: Fin::Roto };
    if ctrl.corte() {
        p.fin = Fin::Cortado;
        return p;
    }
    let motor = motor_disponible();
    let Some((programa, opciones)) = motor.split_first() else { return p };
    let limites: Vec<Duration> = lote
        .iter()
        .map(|(f, tam)| limite(*tam, abrir_zip(f, *tam).map_or(0, |z| z.len()), ctrl.tope()))
        .collect();
    let lista_file = carpeta_privada().join(format!("gigishell-eventd-lote.{}", std::process::id()));
    let mut lista = vec![];
    for (f, _) in lote {
        lista.extend_from_slice(f.as_os_str().as_bytes());
        lista.push(b'\n');
    }
    if let Err(e) = fs::write(&lista_file, &lista) {
        log(&format!("antivirus: no se pudo escribir la lista del lote: {e}"));
        return p;
    }
    let mut c = Command::new(programa);
    c.args(opciones);
    if programa == "clamscan" {
        // Vale para todos los ficheros: el del más lento. Los demás los corta este bucle.
        let mayor = limites.iter().max().copied().unwrap_or_default();
        c.arg(format!("--max-scantime={}", mayor.as_millis()));
    }
    let mut arg_lista = OsString::from("--file-list=");
    arg_lista.push(&lista_file);
    // Que no sobreviva al monitor: puede ser media hora de análisis con ~1 GB de RAM.
    unsafe {
        c.pre_exec(|| {
            libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL);
            Ok(())
        });
    }
    let hijo = c.arg(arg_lista).stdout(Stdio::piped()).stderr(Stdio::piped()).stdin(Stdio::null()).spawn();
    let Ok(mut hijo) = hijo else {
        let _ = fs::remove_file(&lista_file);
        log("antivirus: no se pudo lanzar clamscan");
        return p;
    };
    // Si falta RAM, que el OOM-killer se lleve a clamscan antes que al juego.
    let _ = fs::write(format!("/proc/{}/oom_score_adj", hijo.id()), "1000");

    // Las salidas se leen en otros hilos: una tubería llena dejaría a clamscan bloqueado.
    let (tx, rx) = channel::<Vec<u8>>();
    let salida = hijo.stdout.take().unwrap();
    let mut errores = hijo.stderr.take().unwrap();
    let mut fin = None;
    let mut otras = vec![]; // líneas que no son resultado: pueden traer el motivo de un fallo
    let stderr = std::thread::scope(|s| {
        s.spawn(move || {
            // Una última línea sin `\n` (proceso muerto a mitad) no es de fiar.
            let mut r = BufReader::new(salida);
            let mut l = vec![];
            while r.read_until(b'\n', &mut l).is_ok_and(|n| n > 0) {
                if l.pop() != Some(b'\n') || tx.send(std::mem::take(&mut l)).is_err() {
                    break;
                }
            }
        });
        let hilo_err = s.spawn(move || {
            let mut e = vec![];
            let _ = errores.read_to_end(&mut e);
            e
        });
        let mut actual = 0;
        let mut desde = Instant::now();
        let visible = |i: usize| contenedor.unwrap_or(&lote[i].0);
        let posiciones: HashMap<&[u8], usize> = lote.iter().enumerate().map(|(i, (f, _))| (f.as_os_str().as_bytes(), i)).collect();
        if contenedor.is_none() {
            ctrl.empieza(&lote[0].0);
        }
        let mut revisado = Instant::now();
        loop {
            match rx.recv_timeout(Duration::from_secs(1)) {
                Ok(l) => {
                    let Some((ruta, v)) = interpretar(&l) else {
                        if otras.len() < 5 {
                            otras.push(l);
                        }
                        continue;
                    };
                    let Some(&i) = posiciones.get(ruta) else { continue };
                    let (f, tam) = &lote[i];
                    if !matches!(v, Veredicto::SinAnalizar(_)) {
                        ctrl.medida(f, *tam, desde.elapsed(), p.resultados.is_empty());
                    }
                    p.resultados.push((PathBuf::from(OsString::from_vec(ruta.to_vec())), v));
                    desde = Instant::now();
                    actual = i + 1;
                    if contenedor.is_none() {
                        ctrl.termina(f, *tam);
                        if let Some((sig, _)) = lote.get(actual) {
                            ctrl.empieza(sig);
                        }
                    }
                }
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => break,
            }
            if revisado.elapsed() < Duration::from_secs(1) {
                continue;
            }
            revisado = Instant::now();
            // Cada segundo de más con un juego arrancando es un segundo con ~1 GB retenido.
            if ctrl.corte() {
                fin = Some(Fin::Cortado);
            } else if actual < lote.len() {
                let margen = if p.resultados.is_empty() { MARGEN_CARGA } else { Duration::from_secs(5) };
                if ctrl.cancelado(visible(actual)) {
                    fin = Some(Fin::Apartado(lote[actual].0.clone(), Motivo::Cancelado));
                } else if desde.elapsed() > limites[actual] + margen {
                    fin = Some(Fin::Apartado(lote[actual].0.clone(), Motivo::Tiempo));
                }
            }
            if fin.is_some() {
                let _ = hijo.kill();
                break;
            }
        }
        drop(rx);
        hilo_err.join().unwrap_or_default()
    });
    let rc = hijo.wait().ok().and_then(|s| s.code());
    let _ = fs::remove_file(&lista_file);
    p.fin = fin.unwrap_or_else(|| match rc {
        _ if p.resultados.len() == lote.len() => Fin::Acabado,
        Some(2) if p.resultados.is_empty() && error_de_firmas(&stderr) => Fin::SinFirmas,
        rc => {
            // «No such file» va a stderr, pero «ruta: Access denied» a stdout.
            let err = String::from_utf8_lossy(&stderr).lines().find(|l| !l.trim().is_empty()).map(String::from);
            let motivo = err.or_else(|| otras.first().map(|l| String::from_utf8_lossy(l).into_owned())).unwrap_or_default();
            log(&format!("antivirus: {} de {} sin analizar (código {rc:?}: {})",
                lote.len() - p.resultados.len(), lote.len(), recortar(&motivo)));
            if matches!(rc, None | Some(126) | Some(127)) { Fin::Roto } else { Fin::Acabado }
        }
    });
    p
}

// ── ZIP por tandas ────────────────────────────────────────────────────────────

pub type Zip = zip::ZipArchive<fs::File>;

/// Por dónde va un ZIP a medias. En memoria: si eventd se reinicia, se empieza de nuevo.
#[derive(Default)]
struct Avance {
    firma: (i64, u64),
    indice: usize,
    tanda: usize,
    bytes: u64,
    gastado: Duration,
    cifrados: usize,
    sin_mirar: usize,
    amenazas: Vec<Amenaza>,
}

/// Por contenido, no por extensión. Los de menos de 64 KB no se abren: ni son grandes ni
/// caben en ellos ficheros suficientes para alargar el límite de tiempo.
pub fn abrir_zip(ruta: &Path, tam: u64) -> Option<Zip> {
    if tam < 64 * 1024 {
        return None;
    }
    let mut f = fs::File::open(ruta).ok()?;
    let mut cab = [0u8; 4];
    f.read_exact(&mut cab).ok()?;
    if cab != *b"PK\x03\x04" {
        return None;
    }
    zip::ZipArchive::new(f).ok()
}

pub fn es_zip(ruta: &Path, tam: u64) -> bool {
    abrir_zip(ruta, tam).is_some()
}

/// ¿Lleva algo con contraseña?
pub fn zip_cifrado(ruta: &Path, tam: u64) -> bool {
    abrir_zip(ruta, tam).is_some_and(|mut z| (0..z.len()).any(|i| z.by_index_raw(i).is_ok_and(|e| e.encrypted())))
}

fn peso_abierto(z: &mut Zip) -> u64 {
    let mut total = 0u64;
    for i in 0..z.len() {
        total = total.saturating_add(z.by_index_raw(i).map_or(0, |e| e.size()));
    }
    total
}

fn disco_libre(dir: &Path) -> Option<u64> {
    let c = std::ffi::CString::new(dir.as_os_str().as_bytes()).ok()?;
    let mut v: libc::statvfs = unsafe { std::mem::zeroed() };
    (unsafe { libc::statvfs(c.as_ptr(), &mut v) } == 0).then_some(v.f_bavail as u64 * v.f_frsize as u64)
}

struct Extraida {
    /// (fichero temporal, nombre dentro del ZIP, tamaño)
    ficheros: Vec<(PathBuf, String, u64)>,
    siguiente: usize,
    bytes: u64,
    cifrados: usize,
    sin_mirar: usize,
    cortado: bool,
}

/// Saca la tanda que empieza en `desde`. Los ficheros se llaman por su número, nunca por la
/// ruta que traiga el ZIP (`../../.bashrc`), y se cuentan los bytes que salen de verdad, no
/// los que el ZIP declara.
fn extraer(z: &mut Zip, desde: usize, dir: &Path, tope: u64, parar: &dyn Fn() -> bool) -> std::io::Result<Extraida> {
    let mut x = Extraida { ficheros: vec![], siguiente: desde, bytes: 0, cifrados: 0, sin_mirar: 0, cortado: false };
    let mut buf = vec![0u8; 256 * 1024];
    let mut revisado = Instant::now();
    while x.siguiente < z.len() {
        let i = x.siguiente;
        let (tam, cifrado, normal) = match z.by_index_raw(i) {
            Ok(e) => (e.size(), e.encrypted(), !e.is_dir() && !e.is_symlink()),
            Err(_) => (0, false, false),
        };
        if normal && !cifrado && tam <= TOPE_FICHERO && x.bytes > 0 && x.bytes + tam > tope {
            break;
        }
        x.siguiente += 1;
        if cifrado {
            x.cifrados += 1;
            continue;
        }
        if tam > TOPE_FICHERO {
            x.sin_mirar += 1;
            continue;
        }
        if !normal {
            continue;
        }
        let Ok(mut e) = z.by_index(i) else {
            x.sin_mirar += 1; // método de compresión que no se sabe abrir
            continue;
        };
        let nombre = e.name().map_or_else(|_| format!("archivo {i}"), |n| n.into_owned());
        let destino = dir.join(i.to_string());
        let mut f = fs::File::create(&destino)?;
        let mut escrito = 0u64;
        let entero = loop {
            if revisado.elapsed() >= Duration::from_secs(1) {
                revisado = Instant::now();
                if parar() {
                    x.cortado = true;
                    return Ok(x);
                }
            }
            match e.read(&mut buf) {
                Ok(0) => break true,
                Ok(n) => {
                    escrito += n as u64;
                    if escrito > tam {
                        break false; // miente sobre su tamaño
                    }
                    f.write_all(&buf[..n])?;
                }
                Err(_) => break false, // dañado
            }
        };
        x.bytes += escrito.min(tam);
        if !entero {
            x.sin_mirar += 1; // lo que salió se analiza igual
        }
        if escrito > 0 {
            x.ficheros.push((destino, nombre, escrito.min(tam)));
        }
    }
    Ok(x)
}

fn analizar_por_tandas(ruta: &Path, tam: u64, ctrl: &dyn Control, a: &mut Analisis) {
    let Some(mut z) = abrir_zip(ruta, tam) else {
        a.fallidos.push(ruta.to_path_buf()); // cambió desde que se eligió
        return;
    };
    let total = peso_abierto(&mut z);
    let tandas = total.div_ceil(TANDA).max(1) as usize;
    let firma = fs::metadata(ruta).map(|m| (m.mtime(), m.size())).unwrap_or_default();
    let guardado = AVANCES.lock().unwrap().remove(ruta).filter(|v| v.firma == firma);
    let mut v = guardado.unwrap_or(Avance { firma, ..Default::default() });
    let dir = carpeta_tandas();
    ctrl.empieza(ruta);
    let parar = || ctrl.corte() || ctrl.cancelado(ruta);
    let motivo = loop {
        if v.indice >= z.len() {
            break None;
        }
        if ctrl.cancelado(ruta) {
            break Some(Motivo::Cancelado);
        }
        if ctrl.tope().is_some_and(|t| v.gastado > t) {
            break Some(Motivo::Tiempo);
        }
        ctrl.tanda(ruta, (v.tanda + 1).min(tandas), tandas, v.bytes);
        limpiar_restos();
        if fs::create_dir_all(&dir).is_err() || disco_libre(&dir).is_some_and(|l| l < TANDA + MARGEN_DISCO) {
            break Some(Motivo::Disco);
        }
        let t0 = Instant::now();
        let x = match extraer(&mut z, v.indice, &dir, TANDA, &parar) {
            Ok(x) => x,
            Err(e) => {
                log(&format!("antivirus: no se pudo descomprimir una tanda: {e}"));
                break Some(Motivo::Disco);
            }
        };
        if x.cortado {
            v.gastado += t0.elapsed();
            if ctrl.cancelado(ruta) {
                break Some(Motivo::Cancelado);
            }
            a.cortado = true;
            break None;
        }
        let mut resto: Vec<(PathBuf, u64)> = x.ficheros.iter().map(|(f, _, t)| (f.clone(), *t)).collect();
        let (mut cifrados, mut sin_mirar, mut nuevas) = (x.cifrados, x.sin_mirar, vec![]);
        let mut cancelado = false;
        while !resto.is_empty() {
            let p = pasada(&resto, Some(ruta), ctrl);
            for (f, ver) in &p.resultados {
                match ver {
                    Veredicto::Limpio => {}
                    Veredicto::SinAnalizar(Motivo::Cifrado) => cifrados += 1,
                    Veredicto::SinAnalizar(_) => sin_mirar += 1,
                    Veredicto::Amenaza(firma) => nuevas.push(Amenaza {
                        ruta: ruta.to_path_buf(),
                        interno: x.ficheros.iter().find(|(t, _, _)| t == f).map(|(_, n, _)| n.clone()),
                        firma: firma.clone(),
                        origen: Origen::ClamAV,
                    }),
                }
            }
            let vistos: HashSet<&PathBuf> = p.resultados.iter().map(|(f, _)| f).collect();
            resto.retain(|(f, _)| !vistos.contains(f));
            match p.fin {
                Fin::Acabado => {
                    sin_mirar += resto.len();
                    resto.clear();
                }
                Fin::Apartado(_, Motivo::Cancelado) => {
                    cancelado = true;
                    break;
                }
                Fin::Apartado(f, _) => {
                    sin_mirar += 1;
                    resto.retain(|(r, _)| *r != f);
                }
                Fin::Cortado => {
                    a.cortado = true;
                    break;
                }
                Fin::SinFirmas => {
                    a.sin_firmas = true;
                    break;
                }
                Fin::Roto => break,
            }
        }
        v.gastado += t0.elapsed();
        if cancelado {
            v.amenazas.extend(nuevas);
            break Some(Motivo::Cancelado);
        }
        if !resto.is_empty() {
            break None; // cortada o rota: esta tanda se repite entera
        }
        v.amenazas.extend(nuevas);
        v.cifrados += cifrados;
        v.sin_mirar += sin_mirar;
        v.bytes += x.bytes;
        v.indice = x.siguiente;
        v.tanda += 1;
    };
    limpiar_restos();
    if motivo.is_none() && v.indice < z.len() {
        AVANCES.lock().unwrap().insert(ruta.to_path_buf(), v);
        return;
    }
    let faltan = v.cifrados + v.sin_mirar;
    let con_amenaza = !v.amenazas.is_empty();
    a.amenazas.append(&mut v.amenazas);
    if let (Some(m), false) = (motivo, con_amenaza) {
        a.inciertos.insert(ruta.to_path_buf(), m.into());
    } else if faltan > 0 && !con_amenaza {
        let motivo = if v.sin_mirar == 0 { Motivo::Cifrado } else { Motivo::Limite };
        a.inciertos.insert(ruta.to_path_buf(), Incierto { motivo, parcial: Some(faltan) });
    } else {
        a.hechos.insert(ruta.to_path_buf());
    }
    ctrl.termina(ruta, tam);
}

#[cfg(test)]
mod tests {
    use super::*;
    use zip::write::SimpleFileOptions;

    #[test]
    fn limites_de_tiempo() {
        let min5 = Some(Duration::from_secs(300));
        assert_eq!(limite(10, 0, min5), Duration::from_secs(30));
        assert_eq!(limite(100_000_000, 0, min5), Duration::from_secs(90));
        assert_eq!(limite(1_000_000, 10_500, min5).as_secs(), 135);
        assert_eq!(limite(2_000_000_000, 0, min5), Duration::from_secs(300));
        assert_eq!(limite(2_000_000_000, 0, None).as_secs(), 1230);
    }

    fn zip_de(nombre: &str, ficheros: &[(&str, Vec<u8>)]) -> (PathBuf, PathBuf) {
        let dir = std::env::temp_dir().join(format!("eventd-motor-{nombre}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("sale")).unwrap();
        let ruta = dir.join("a.zip");
        let mut w = zip::ZipWriter::new(fs::File::create(&ruta).unwrap());
        for (n, d) in ficheros {
            w.start_file(*n, SimpleFileOptions::default()).unwrap();
            w.write_all(d).unwrap();
        }
        w.finish().unwrap();
        (dir, ruta)
    }

    fn abrir(r: &Path) -> Zip {
        zip::ZipArchive::new(fs::File::open(r).unwrap()).unwrap()
    }

    #[test]
    fn tandas_por_peso_y_nombres_numerados() {
        let (dir, ruta) = zip_de("tandas", &[("../../fuera.sh", vec![1; 600]), ("b", vec![2; 600]), ("grande", vec![3; 5000]), ("c", vec![4; 10])]);
        let sale = dir.join("sale");
        let mut z = abrir(&ruta);
        assert_eq!(peso_abierto(&mut z), 6210);
        let mut desde = 0;
        let mut vistas = vec![];
        while desde < z.len() {
            let x = extraer(&mut z, desde, &sale, 1000, &|| false).unwrap();
            for (f, _, t) in &x.ficheros {
                assert_eq!(f.parent().unwrap(), sale, "nada sale de la carpeta");
                assert_eq!(fs::metadata(f).unwrap().len(), *t);
            }
            vistas.push(x.ficheros.iter().map(|(_, n, _)| n.clone()).collect::<Vec<_>>());
            desde = x.siguiente;
        }
        assert_eq!(vistas, vec![vec!["../../fuera.sh"], vec!["b"], vec!["grande"], vec!["c"]]);
        assert!(!dir.join("fuera.sh").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn entrada_que_miente_sobre_su_tamano() {
        let (dir, ruta) = zip_de("miente", &[("bomba", vec![0; 100_000])]);
        // Se baja a 10 el tamaño declarado, en la cabecera local y en la central.
        let mut b = fs::read(&ruta).unwrap();
        let real = 100_000u32.to_le_bytes();
        let sitios: Vec<usize> = (0..b.len() - 4).filter(|&i| b[i..i + 4] == real).collect();
        assert_eq!(sitios.len(), 2);
        for i in sitios {
            b[i..i + 4].copy_from_slice(&10u32.to_le_bytes());
        }
        fs::write(&ruta, b).unwrap();
        let x = extraer(&mut abrir(&ruta), 0, &dir.join("sale"), 1000, &|| false).unwrap();
        assert_eq!(x.sin_mirar, 1, "no puede pasar por limpia");
        assert!(x.bytes <= 10);
        fs::remove_dir_all(&dir).unwrap();
    }
}
