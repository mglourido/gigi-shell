//! Escáner de Descargas. Decisiones de fondo: memo por mtime|tamaño + hash de CONTENIDO, un
//! solo clamscan por lote, pausas, y un `clamscan` que no acaba en 0/1 solo marca lo que
//! trae su línea de resultado (rc 2 también es un fichero borrado a mitad, no solo «sin firmas»).
//!
//! - inotify es solo el DESPERTADOR, con watches propios (recursivos, se reponen en cada
//!   barrido).
//! - El hash (XXH64, idéntico a `xxh64sum`) se calcula en proceso, en un hilo con
//!   prioridad `nice 19` + E/S idle creado para cada lote. Un hilo aparte y no este:
//!   la prioridad se hereda, y el botón «Lanzar aislado» lanza la app del usuario
//!   desde aquí — no puede salir con prioridad idle.
//! - `clamscan` sigue siendo un proceso (`nice -n 19 ionice -c 3` si existen).
//! - **Las rutas son BYTES (`PathBuf`), nunca texto.** Un nombre que no es UTF-8 (un
//!   `.zip` de Windows extraído sin `-O`, un torrent en Latin-1) convertido a `String`
//!   pasa a llevar U+FFFD y deja de existir: no se hasheaba, no se avisaba y ClamAV no
//!   lo veía NUNCA, en silencio. Solo se pasa a texto lo que se enseña en un aviso.
//! - Con `--simular` no se escribe ningún estado en disco (índice, hashes): así puede
//!   correr junto a la instancia real sin pisarle el índice.

use std::collections::{HashMap, HashSet};
use std::ffi::{OsStr, OsString};
use std::fs;
use std::io::Write;
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant, SystemTime};

use crate::clamav::{Motivo, TOPE_FICHERO};
use crate::cola::{self, ControlAuto};
use crate::motor::{self, Incierto};
use crate::notif::{aviso_con_boton, formatear, log, notificar, recortar, Grupo, Salida};
use crate::sistema::{directorio_configuracion, hay_juegos_abiertos, home, Config};

const DELAY: Duration = Duration::from_secs(13);
const SETTLE: u64 = 15;
const DEBOUNCE: Duration = Duration::from_secs(3);
const DEBOUNCE_TOPE: Duration = Duration::from_secs(30);
/// Reintento de lo que no pudo cerrarse por un fallo (motor sin firmas, clamscan
/// caído, inotify sin watches): el ritmo de antes, sin martillear.
const RED_SEGURIDAD: Duration = Duration::from_secs(300);
/// Sin nada pendiente solo despierta inotify; esto es la última red frente a lo que
/// inotify no ve (un cambio sin cierre de escritura).
const RED_LARGA: Duration = Duration::from_secs(3600);
/// En pausa (juego, ahorro, batería) solo se miran las banderas, sin recorrer nada.
const REVISION_PAUSA: Duration = Duration::from_secs(30);
/// Tiempo mínimo con la pausa levantada antes de retomar el análisis.
const CALMA_PAUSA: Duration = Duration::from_secs(15);
/// Enlazar descargas: con una descarga aún en curso, lo ya listo espera para ir en el mismo
/// `clamscan` (cada uno carga la base entera: ~1 GB de RAM y ~5 s de CPU, medido). Sin
/// sondear: el fin de la descarga (renombrar el temporal) despierta por inotify; esto es
/// solo la revisión por si se para sin renombrar, y el tope para no retrasar lo listo.
const SEGUIMIENTO: Duration = Duration::from_secs(15);
const ENLACE_TOPE: Duration = Duration::from_secs(45);
/// RAM mínima para lanzar `clamscan`: cargar la base son ~970 MB de pico (medido, ClamAV
/// 1.5.4). Con menos DISPONIBLE se aplaza; con menos TOTAL el escáner no corre (Ajustes
/// tampoco deja activarlo, `RAM_MINIMA_ANTIVIRUS` en preferencias.ts).
const RAM_MINIMA: u64 = 1536 * 1024 * 1024;
const GIB: f64 = 1_073_741_824.0;
const CAP_LISTA: usize = 300;

// ── Utilidades puras (con tests) ──────────────────────────────────────────────

/// `mtime|tamaño` de un fichero: lo que dice si cambió. 16 B sin asignación (antes, un
/// `String` por fichero en el índice y otro por fichero en cada barrido).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Firma {
    mtime: i64,
    tam: u64,
}

impl Firma {
    fn de(m: &fs::Metadata) -> Self {
        Firma { mtime: m.mtime(), tam: m.size() }
    }

    /// Segundos desde la última escritura (negativo: mtime en el futuro).
    fn edad(&self, ahora: i64) -> i64 {
        ahora - self.mtime
    }
}

/// Ruta como texto JSON. Una ruta no UTF-8 va en hex (`rutaHex`): convertida a texto
/// perdería bytes y dejaría de existir (ver la cabecera).
fn ruta_a_json(p: &Path) -> (&'static str, String) {
    match p.to_str() {
        Some(s) => ("ruta", s.to_string()),
        None => ("rutaHex", ruta_bytes(p).iter().map(|b| format!("{b:02x}")).collect()),
    }
}

fn ruta_de_json(v: &serde_json::Value) -> Option<PathBuf> {
    if let Some(s) = v.get("ruta").and_then(|x| x.as_str()) {
        return Some(PathBuf::from(s));
    }
    let h = v.get("rutaHex")?.as_str()?;
    if h.len() % 2 != 0 {
        return None;
    }
    let b: Option<Vec<u8>> = (0..h.len()).step_by(2).map(|i| u8::from_str_radix(h.get(i..i + 2)?, 16).ok()).collect();
    Some(PathBuf::from(OsString::from_vec(b?)))
}

/// Contadores de reintentos → JSON de `download-reintentos.json`.
pub fn fallos_a_json(fallos: &HashMap<PathBuf, (Firma, u32)>) -> serde_json::Value {
    let archivos: Vec<serde_json::Value> = fallos
        .iter()
        .map(|(f, (sig, n))| {
            let (clave, ruta) = ruta_a_json(f);
            serde_json::json!({ clave: ruta, "mtime": sig.mtime, "tamano": sig.tam, "fallos": n })
        })
        .collect();
    serde_json::json!({ "version": 1, "archivos": archivos })
}

/// Inverso de `fallos_a_json`. `None` si algo no se entiende, aunque sea una sola
/// entrada: la caché entera se borra (ver `cargar_cache`).
pub fn fallos_de_json(v: &serde_json::Value) -> Option<HashMap<PathBuf, (Firma, u32)>> {
    v.get("archivos")?
        .as_array()?
        .iter()
        .map(|e| {
            let sig = Firma { mtime: e.get("mtime")?.as_i64()?, tam: e.get("tamano")?.as_u64()? };
            let n = u32::try_from(e.get("fallos")?.as_u64()?).ok()?;
            Some((ruta_de_json(e)?, (sig, n)))
        })
        .collect()
}

/// `download-hashes`: un XXH64 en hex por línea. `None` si alguna línea no lo es.
fn hashes_de(b: &[u8]) -> Option<HashSet<u64>> {
    let mut s: HashSet<u64> = std::str::from_utf8(b)
        .ok()?
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| u64::from_str_radix(l.trim(), 16).ok())
        .collect::<Option<_>>()?;
    s.shrink_to_fit();
    Some(s)
}

/// `download-index`: la cabecera y, por fichero, 24 B en little-endian: clave de la ruta
/// (`clave`), mtime y tamaño. Ni rutas ni texto: ~0,5 MB con 22 000 ficheros, donde el
/// formato de texto con la ruta entera pesaba 4 MB y había que reescribirlo en cada cambio.
const INDICE_CABECERA: &[u8; 8] = b"GGDIDX2\n";

/// Hasta `GGDIDX1` el escáner sellaba como limpio lo que ClamAV se saltaba por sus límites
/// o por llevar contraseña, y ese sello es por contenido y permanente. Al encontrar un índice
/// de entonces se tiran él y los hashes, y Descargas se analiza de nuevo. Los hashes primero:
/// si se corta entre medias, el índice viejo sigue ahí y se repite.
fn descartar_sellado_viejo(indice: &Path, hashes: &Path) {
    if fs::read(indice).is_ok_and(|b| b.starts_with(b"GGDIDX1\n")) {
        let _ = fs::remove_file(hashes);
        let _ = fs::remove_file(indice);
    }
}
const INDICE_REGISTRO: usize = 24;

fn indice_de(b: &[u8]) -> Option<HashMap<u64, Firma>> {
    let (registros, resto) = b.strip_prefix(INDICE_CABECERA.as_slice())?.as_chunks::<INDICE_REGISTRO>();
    if !resto.is_empty() {
        return None;
    }
    let n = |r: &[u8; INDICE_REGISTRO], i: usize| {
        let mut a = [0u8; 8];
        a.copy_from_slice(&r[i..i + 8]);
        u64::from_le_bytes(a)
    };
    let mut idx = HashMap::with_capacity(registros.len());
    for r in registros {
        idx.insert(n(r, 0), Firma { mtime: n(r, 8) as i64, tam: n(r, 16) });
    }
    Some(idx)
}

fn indice_a_bytes(idx: &HashMap<u64, Firma>) -> Vec<u8> {
    let mut s = Vec::with_capacity(INDICE_CABECERA.len() + idx.len() * INDICE_REGISTRO);
    s.extend_from_slice(INDICE_CABECERA);
    for (k, sig) in idx {
        s.extend_from_slice(&k.to_le_bytes());
        s.extend_from_slice(&sig.mtime.to_le_bytes());
        s.extend_from_slice(&sig.tam.to_le_bytes());
    }
    s
}

/// Clave de una ruta en el índice: el XXH64 de sus BYTES. 8 B en vez de la ruta entera
/// (~170 B de media aquí): con 22 000 ficheros el índice pasó de ~5 MB en memoria, más lo
/// que dejaba fragmentado cada barrido, a menos de 1 MB. Una colisión solo haría saltarse
/// un fichero si además coincidieran su mtime y su tamaño; y el memo de contenido ya
/// confía en este mismo hash.
pub fn clave(ruta: &[u8]) -> u64 {
    let mut h = crate::xxh64::Xxh64::default();
    h.update(ruta);
    h.digest()
}

/// Sufijo sin distinguir mayúsculas y sin copiar la ruta: va una vez por fichero en cada
/// barrido.
fn termina_en_ci(p: &Path, sufijos: &[&str]) -> bool {
    let b = p.as_os_str().as_bytes();
    sufijos
        .iter()
        .any(|s| b.len() >= s.len() && b[b.len() - s.len()..].eq_ignore_ascii_case(s.as_bytes()))
}

pub fn es_temporal(p: &Path) -> bool {
    termina_en_ci(p, &[
        ".part", ".crdownload", ".download", ".opdownload", ".partial", ".tmp", ".temp", ".aria2",
        ".!qb", ".!ut", ".bc!", ".crswap",
    ])
}

/// `${f%.*}`: quita desde el ÚLTIMO punto de la ruta entera.
pub fn sin_extension(b: &[u8]) -> &[u8] {
    &b[..b.iter().rposition(|&c| c == b'.').unwrap_or(b.len())]
}

pub fn extension_lanzable(p: &Path) -> bool {
    termina_en_ci(p, &[".appimage", ".run", ".sh", ".bin", ".exe", ".msi", ".deb", ".rpm", ".desktop"])
}

fn c_ruta(p: &Path) -> std::ffi::CString {
    std::ffi::CString::new(p.as_os_str().as_bytes()).unwrap_or_default()
}

/// ¿Podrías ejecutarlo? Bit de ejecución, tipo de instalador conocido o binario ELF.
fn es_lanzable(ruta: &Path) -> bool {
    if !ruta.is_file() {
        return false;
    }
    if unsafe { libc::access(c_ruta(ruta).as_ptr(), libc::X_OK) } == 0 || extension_lanzable(ruta) {
        return true;
    }
    let mut cab = [0u8; 4];
    fs::File::open(ruta).and_then(|mut f| std::io::Read::read_exact(&mut f, &mut cab)).is_ok() && cab == *b"\x7fELF"
}

/// Ajustes del escáner que se releen en cada barrido (aplican sin reiniciar).
#[derive(Debug, PartialEq)]
pub struct AjustesDl {
    pub pausa_ahorro: bool,
    pub pausa_bateria: bool,
    pub pausa_juego: bool,
    pub max_bytes: u64,
    /// Reintentos tras el primer fallo de un fichero (ilegible, error del motor con
    /// ese fichero). 0 = sin reintentos. `dlRetryEnabled: false` también da 0.
    pub reintentos: u32,
    /// Avisar cuando un fichero agota los reintentos y queda sin analizar.
    pub avisar_sin_analizar: bool,
    /// Enlazar descargas simultáneas en un solo análisis (ver `ENLACE_TOPE`).
    pub enlazar: bool,
    /// Partir los ZIP grandes en tandas (`motor.rs`).
    pub tandas: bool,
    /// Los análisis forzados respetan también las pausas de arriba.
    pub ahorro_forzados: bool,
}

/// Los de `security.json` ahora mismo.
pub fn ajustes_actuales() -> AjustesDl {
    ajustes_de(&leer_json(&directorio_configuracion().join("gigishell/security.json")))
}

/// Peso máximo de lo automático. A la mejor velocidad medida (~26 MB/s), en los 5 minutos de
/// tope por fichero caben ~7,5 GB.
const MAX_GB: f64 = 8.0;

pub fn ajustes_de(v: &serde_json::Value) -> AjustesDl {
    let b = |k: &str, def: bool| v.get(k).and_then(|x| x.as_bool()).unwrap_or(def);
    let gb = v
        .get("dlMaxScanGB")
        .and_then(|x| x.as_f64().or_else(|| x.as_str()?.parse().ok()))
        .filter(|g| *g > 0.0)
        // Antes el valor por defecto era 1 y Ajustes lo guardaba con cualquier otro cambio:
        // sin la marca de que se eligió después, un 1 no es una elección.
        .filter(|g| *g != 1.0 || v.get("dlMaxScanElegido").and_then(|x| x.as_bool()) == Some(true))
        .unwrap_or(MAX_GB);
    let bytes = (gb * GIB) as u64;
    AjustesDl {
        pausa_ahorro: b("dlPauseInPowerSave", true),
        pausa_bateria: b("dlPauseOnBattery", false),
        // Activada por defecto: `false` explícito la apaga (el `// true` de jq no servía).
        pausa_juego: b("dlPauseWhileGaming", true),
        max_bytes: bytes.max(1),
        reintentos: if b("dlRetryEnabled", true) {
            v.get("dlMaxRetries").and_then(|x| x.as_u64()).map_or(1, |n| n.min(u32::MAX as u64) as u32)
        } else {
            0
        },
        avisar_sin_analizar: b("dlNotifyUnscanned", true),
        enlazar: b("dlLinkDownloads", true),
        tandas: b("avTandasZip", true),
        ahorro_forzados: b("avAhorroForzados", true),
    }
}

/// Umbral del modo ahorro: un decimal se trunca a su parte entera y una cadena
/// no vale (→ 15).
pub fn umbral_de(v: &serde_json::Value) -> u64 {
    v.get("thresholdPct").and_then(|x| x.as_f64()).filter(|x| *x >= 0.0).map(|x| x as u64).unwrap_or(15)
}

/// ¿Cuenta como batería DEL SISTEMA? `scope=Device` es un periférico (el ratón); un
/// `type` distinto de Battery es el cargador. Sin `type`, o vacío, cuenta (BAT0 de
/// portátil sin esos atributos).
pub fn es_bateria_del_sistema(scope: Option<&str>, tipo: Option<&str>) -> bool {
    scope != Some("Device") && tipo.is_none_or(|t| t.is_empty() || t == "Battery")
}

/// Lo leído de una batería: `(unidad, ahora, llena)` en energía o en carga, y `capacity`.
pub struct Bateria {
    pub cifras: Option<(&'static str, u64, u64)>,
    pub capacidad: Option<u64>,
}

/// Porcentaje del conjunto, como `hypr/scripts/lib/bateria.sh`: con dos o más se suman sus cifras
/// (si todas las dan en la misma unidad) o se promedia `capacity`; con una, su `capacity`.
pub fn porcentaje_conjunto(baterias: &[Bateria]) -> Option<u64> {
    if let [primera, _, ..] = baterias {
        let cifras: Option<Vec<_>> = baterias
            .iter()
            .map(|b| b.cifras.filter(|c| primera.cifras.is_some_and(|p| p.0 == c.0)))
            .collect();
        let (ahora, llena) = cifras.iter().flatten().fold((0, 0), |(a, l), c| (a + c.1, l + c.2));
        if llena > 0 {
            return Some((ahora * 100 + llena / 2) / llena);
        }
    }
    let pct: Vec<u64> = baterias.iter().filter_map(|b| b.capacidad).collect();
    let n = pct.len() as u64;
    (n > 0).then(|| (pct.iter().sum::<u64>() + n / 2) / n)
}

/// Avisos de malware del lote: misma deduplicación, recorte a 300 caracteres y tope de
/// entradas de la agrupación.
pub fn items_malware(detecciones: &[String]) -> (Vec<(String, usize)>, usize) {
    let mut items: Vec<(String, usize)> = vec![];
    for d in detecciones {
        let t = recortar(d);
        if let Some(i) = items.iter().position(|(x, _)| *x == t) {
            items[i].1 += 1;
        } else if items.len() < CAP_LISTA {
            items.push((t, 1));
        }
    }
    (items, detecciones.len())
}

// ── Energía y juego, leídos en vivo (sin depender de AGS salvo el flag) ────────

fn baterias_del_sistema() -> Vec<PathBuf> {
    let Ok(d) = fs::read_dir("/sys/class/power_supply") else { return vec![] };
    let mut v: Vec<PathBuf> = d
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            let leer = |f: &str| fs::read_to_string(p.join(f)).map(|s| s.trim().to_string()).ok();
            es_bateria_del_sistema(leer("scope").as_deref(), leer("type").as_deref())
                && leer("present").is_none_or(|x| x != "0")
        })
        .collect();
    v.sort();
    v
}

fn con_bateria() -> bool {
    baterias_del_sistema()
        .iter()
        .any(|p| fs::read_to_string(p.join("status")).is_ok_and(|s| s.trim() == "Discharging"))
}

fn leer_bateria(p: &Path) -> Bateria {
    let numero = |f: String| fs::read_to_string(p.join(f)).ok()?.trim().parse::<u64>().ok();
    let cifras = ["energy", "charge"]
        .into_iter()
        .find_map(|u| Some((u, numero(format!("{u}_now"))?, numero(format!("{u}_full"))?)));
    Bateria { cifras, capacidad: numero("capacity".into()) }
}

fn porcentaje_bateria() -> u64 {
    let baterias: Vec<Bateria> = baterias_del_sistema().iter().map(|p| leer_bateria(p)).collect();
    porcentaje_conjunto(&baterias).unwrap_or(100)
}

/// Un campo de `/proc/meminfo` en bytes (`MemTotal:  16314464 kB`).
pub fn meminfo_bytes(texto: &str, clave: &str) -> Option<u64> {
    let resto = texto.lines().find_map(|l| l.strip_prefix(clave)?.strip_prefix(':'))?;
    let kib: u64 = resto.split_whitespace().next()?.parse().ok()?;
    Some(kib * 1024)
}

/// RAM del sistema según `/proc/meminfo`. Ilegible → `None`, y quien llama no bloquea
/// nada (fail-open: un `/proc` raro no debe apagar el antivirus en silencio).
fn ram(clave: &str) -> Option<u64> {
    meminfo_bytes(&fs::read_to_string("/proc/meminfo").ok()?, clave)
}

fn leer_json(p: &Path) -> serde_json::Value {
    fs::read_to_string(p).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(serde_json::Value::Null)
}

/// ¿Hay que pausar AHORA el análisis, y por qué? Fail-open. OJO: aquí «jugando» es el
/// `gaming` a secas, sin la gracia de foco de la puerta de los sondeos — y tiene su
/// propio interruptor en la UI.
pub fn motivo_pausa(a: &AjustesDl) -> Option<&'static str> {
    if a.pausa_juego && hay_juegos_abiertos() {
        return Some("juego");
    }
    if (a.pausa_bateria || a.pausa_ahorro) && con_bateria() {
        if a.pausa_bateria {
            return Some("bateria");
        }
        let umbral = umbral_de(&leer_json(&directorio_configuracion().join("power-save/config.json")));
        return (porcentaje_bateria() <= umbral).then_some("ahorro");
    }
    None
}

// ── Estado persistente ────────────────────────────────────────────────────────

/// Contenidos que se pueden sellar como «ya analizados»: los de lo que salió limpio. Nunca uno
/// con amenaza, o su copia con otro nombre se daría por vista sin avisar.
fn contenidos_limpios(lote: &[PathBuf], contenidos: &[Option<u64>], hechos: &HashSet<PathBuf>, con_amenaza: &HashSet<&PathBuf>) -> Vec<u64> {
    let de = |cuales: &dyn Fn(&PathBuf) -> bool| -> Vec<u64> {
        lote.iter().zip(contenidos).filter(|(f, _)| cuales(f)).filter_map(|(_, h)| *h).collect()
    };
    let infectados: HashSet<u64> = de(&|f| con_amenaza.contains(f)).into_iter().collect();
    let mut limpios = de(&|f| hechos.contains(f));
    limpios.retain(|h| !infectados.contains(h));
    limpios
}

pub fn fichero_sellos() -> PathBuf {
    home().join(".cache/gigishell/download-hashes")
}

/// Sellos retirados que el escáner aún tiene en memoria. Su cerrojo serializa además las
/// escrituras de `download-hashes`: el escáner añade y un análisis forzado quita.
static RETIRADOS: Mutex<Vec<u64>> = Mutex::new(Vec::new());

fn retirados() -> MutexGuard<'static, Vec<u64>> {
    RETIRADOS.lock().unwrap_or_else(|e| e.into_inner())
}

/// Un contenido que se dio por limpio tiene una amenaza: se vuelve a analizar si reaparece.
pub fn retirar_sello(fichero: &Path, contenido: u64) {
    let mut r = retirados();
    r.push(contenido);
    let Ok(todo) = fs::read_to_string(fichero) else { return };
    let quedan: String = todo
        .lines()
        .filter(|l| u64::from_str_radix(l.trim(), 16) != Ok(contenido))
        .map(|l| format!("{l}\n"))
        .collect();
    let tmp = fichero.with_extension("tmp");
    if quedan.len() < todo.len() && fs::write(&tmp, quedan).is_ok() {
        let _ = fs::rename(&tmp, fichero);
    }
}

fn olvidar_retirados(analizados: &mut HashSet<u64>) {
    for h in retirados().drain(..) {
        analizados.remove(&h);
    }
}

struct Escaner {
    salida: Salida,
    /// false con `--simular`: nada de estado en disco.
    persistir: bool,
    dir: PathBuf,
    hay_motor: bool,
    /// Firma de cada fichero ya cerrado, por la clave de su ruta (`clave`).
    idx: HashMap<u64, Firma>,
    analizados: HashSet<u64>,
    avisados: HashMap<PathBuf, Firma>,
    sembrado: bool,
    avisado_motor: bool,
    /// Ya se dejó en el log que falta RAM (una vez por racha, no cada 5 min).
    avisado_ram: bool,
    /// Fallos por fichero (firma, intentos fallidos), solo mientras haya reintentos
    /// pendientes: se libera al analizarse, al agotarlos, al cambiar el fichero o al
    /// desaparecer. Persiste en `fallos_file` para que reiniciar el daemon no los regale.
    fallos: HashMap<PathBuf, (Firma, u32)>,
    fallos_sucios: bool,
    /// Hubo una pausa y aún no se ha retomado el trabajo.
    tras_pausa: bool,
    /// Primera vez que se vio la pausa levantada; se retoma cuando lleva CALMA_PAUSA así.
    libre_desde: Option<Instant>,
    /// Desde cuándo espera lo listo a que acabe otra descarga (ver `ENLACE_TOPE`).
    enlace_desde: Option<Instant>,
    idx_file: PathBuf,
    hash_file: PathBuf,
    fallos_file: PathBuf,
    cfg: Config,
}

pub fn carpeta_descargas(home: &Path) -> Option<PathBuf> {
    // Locale-aware (aquí es ~/Descargas). xdg-user-dir devuelve $HOME si no está
    // configurada, y eso cuenta como vacío.
    let xdg = Command::new("xdg-user-dir")
        .arg("DOWNLOAD")
        .stderr(Stdio::null())
        .output()
        .ok()
        .map(|o| {
            let mut b = o.stdout;
            while b.last().is_some_and(|c| c.is_ascii_whitespace()) {
                b.pop();
            }
            PathBuf::from(OsString::from_vec(b))
        })
        .filter(|d| !d.as_os_str().is_empty() && d != home && d.is_dir());
    xdg.or_else(|| ["Downloads", "Descargas"].iter().map(|c| home.join(c)).find(|d| d.is_dir()))
}

pub fn segundos_epoch() -> u64 {
    SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn firma(p: &Path) -> Option<Firma> {
    fs::symlink_metadata(p).ok().map(|m| Firma::de(&m))
}

/// Lee una caché del escáner. Si existe pero no se puede leer o no se entiende (formato
/// viejo, corrupta, cortada a medias), se BORRA y se empieza de cero: es regenerable, y
/// aprovechar media caché daría estados que nadie escribió. `None` = no hay caché. Con
/// `--simular` (`persistir == false`) no se borra nada.
fn cargar_cache<T>(ruta: &Path, persistir: bool, leer: impl FnOnce(&[u8]) -> Option<T>) -> Option<T> {
    let motivo = match fs::read(ruta) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return None,
        Err(e) => e.to_string(),
        Ok(b) => match leer(&b) {
            Some(v) => return Some(v),
            None => "formato no reconocido".into(),
        },
    };
    if persistir {
        let _ = fs::remove_file(ruta);
        log(&format!("descargas: {} inválida ({motivo}); se borra y se regenera", nombre_de(ruta)));
    }
    None
}

/// Devuelve al sistema lo que el barrido dejó libre (la lista de carpetas, los ficheros
/// cambiados): glibc se queda esas páginas en la arena del hilo.
fn devolver_memoria() {
    #[cfg(all(target_os = "linux", target_env = "gnu"))]
    unsafe {
        libc::malloc_trim(0);
    }
}

/// Lo que deja un recorrido de Descargas. Solo lo que no coincide con el índice lleva su
/// ruta; del resto basta la clave, sin una asignación por fichero.
#[derive(Default)]
struct Recorrido {
    /// Clave de cada fichero que no es temporal.
    claves: Vec<u64>,
    /// Ficheros (no temporales) cuya firma no es la del índice: nuevos o cambiados.
    cambiados: Vec<(PathBuf, u64, Firma)>,
    /// Por cada temporal (`x.zip.part`), la clave de su nombre final (`x.zip`) y su firma.
    temporales: Vec<(u64, Firma)>,
    /// Los directorios, para reponer los watches.
    dirs: Vec<PathBuf>,
}

/// `find DIR -type f -printf '%T@|%s|%p'`: ficheros regulares, sin seguir enlaces.
/// ITERATIVO a propósito: con recursión, un árbol absurdamente profundo desbordaría la
/// pila del hilo y (con `panic = "abort"`) se llevaría el proceso entero.
fn recorrer(raiz: &Path, idx: &HashMap<u64, Firma>) -> Recorrido {
    let mut r = Recorrido::default();
    let mut pila = vec![raiz.to_path_buf()];
    // Un solo búfer para la ruta de cada entrada: `<dir>/<nombre>`, como `Path::join`.
    let mut ruta: Vec<u8> = Vec::new();
    while let Some(dir) = pila.pop() {
        let Ok(rd) = fs::read_dir(&dir) else { continue };
        ruta.clear();
        ruta.extend_from_slice(ruta_bytes(&dir));
        if ruta.last() != Some(&b'/') {
            ruta.push(b'/');
        }
        let base = ruta.len();
        r.dirs.push(dir);
        for e in rd.flatten() {
            let Ok(m) = e.metadata() else { continue }; // DirEntry::metadata no sigue enlaces
            ruta.truncate(base);
            ruta.extend_from_slice(e.file_name().as_bytes());
            if m.is_dir() {
                pila.push(PathBuf::from(OsString::from_vec(ruta.clone())));
            } else if m.is_file() {
                let sig = Firma::de(&m);
                if es_temporal(Path::new(OsStr::from_bytes(&ruta))) {
                    r.temporales.push((clave(sin_extension(&ruta)), sig));
                    continue;
                }
                let k = clave(&ruta);
                if idx.get(&k) != Some(&sig) {
                    r.cambiados.push((PathBuf::from(OsString::from_vec(ruta.clone())), k, sig));
                }
                r.claves.push(k);
            }
        }
    }
    r
}

/// Hashea en un hilo de prioridad mínima (CPU nice 19 + E/S idle). Devuelve un hash por
/// ruta, en el mismo orden; `None` en una ruta = no se pudo leer. `None` entero = no hubo
/// hilo, así que no se sabe nada de ninguna.
fn hashear_en_segundo_plano(rutas: Vec<PathBuf>) -> Option<Vec<Option<u64>>> {
    let trabajo = move || {
        motor::prioridad_minima();
        rutas.iter().map(|r| crate::xxh64::fichero(r)).collect()
    };
    // Sin hilo no hay hash: el lote se analiza entero, que es lo seguro.
    std::thread::Builder::new().spawn(trabajo).ok()?.join().ok()
}

fn ruta_bytes(p: &Path) -> &[u8] {
    p.as_os_str().as_bytes()
}

impl Escaner {
    fn nuevo(salida: Salida, dir: PathBuf) -> Self {
        let h = home();
        let persistir = salida == Salida::Real;
        let cache = h.join(".cache/gigishell");
        if persistir {
            let _ = fs::create_dir_all(&cache);
            let _ = fs::remove_file(cache.join("download-seen")); // estado viejo (ruta|tamaño)
        }
        let idx_file = cache.join("download-index");
        let hash_file = fichero_sellos();
        if persistir {
            descartar_sellado_viejo(&idx_file, &hash_file);
        }
        // Sin índice válido no hay siembra: el primer barrido lo reconstruye sin avisar de
        // ejecutables ni de grandes, que ya estaban ahí.
        let idx = cargar_cache(&idx_file, persistir, indice_de);
        let sembrado = idx.is_some();
        let idx = idx.unwrap_or_default();
        let analizados = cargar_cache(&hash_file, persistir, hashes_de).unwrap_or_default();
        let fallos_file = cache.join("download-reintentos.json");
        let fallos = if persistir {
            cargar_cache(&fallos_file, persistir, |b| fallos_de_json(&serde_json::from_slice(b).ok()?))
        } else {
            None
        }
        .unwrap_or_default();
        Escaner {
            salida,
            persistir,
            dir,
            hay_motor: !motor::motor_disponible().is_empty(),
            idx,
            analizados,
            avisados: HashMap::new(),
            sembrado,
            avisado_motor: false,
            avisado_ram: false,
            fallos,
            fallos_sucios: false,
            tras_pausa: false,
            libre_desde: None,
            enlace_desde: None,
            idx_file,
            hash_file,
            fallos_file,
            cfg: Config::new(h.join(".config/gigishell/security.json")),
        }
    }

    /// Un barrido completo. Devuelve los directorios vistos (para los watches) y, si
    /// algo quedó PENDIENTE, cuándo volver a barrer aunque inotify no diga nada:
    /// `None` = todo cerrado, basta con esperar al próximo evento.
    fn barrer(&mut self) -> (Vec<PathBuf>, Option<Duration>) {
        self.cfg.recargar(Instant::now());
        let mut dirs = vec![];
        if !self.cfg.activo("downloadScan") {
            // Apagado: al volver a encenderlo no hay evento de Descargas que lo note.
            return (dirs, Some(RED_SEGURIDAD));
        }
        if ram("MemTotal").is_some_and(|t| t < RAM_MINIMA) {
            // Equipo sin RAM para cargar la base: como apagado, aunque security.json diga
            // otra cosa (Ajustes no deja activarlo, pero el fichero puede venir de otro equipo).
            if !self.avisado_ram {
                self.avisado_ram = true;
                log("descargas: menos de 1,5 GB de RAM total; el escáner automático no corre");
            }
            return (dirs, Some(RED_LARGA));
        }
        let ajustes = ajustes_actuales();
        // Un análisis forzado va antes: mientras trabaja, lo automático espera como en pausa.
        let pausa = motivo_pausa(&ajustes);
        cola::pausa_automaticos(pausa);
        if pausa.is_some() || cola::forzado_trabajando() {
            // Difiere TODO sin recorrer: nada se marca y queda pendiente, así que se
            // recoge al levantarse la pausa sin esperar a un evento nuevo.
            self.tras_pausa = true;
            self.libre_desde = None;
            self.enlace_desde = None;
            return (dirs, Some(REVISION_PAUSA));
        }
        if self.tras_pausa {
            // Histéresis: salir del juego y volver a entrar no debe arrancar un barrido
            // + clamscan (~13 s solo de cargar firmas) que la pausa mataría enseguida.
            // Se retoma cuando la pausa lleva CALMA_PAUSA levantada; si vuelve antes,
            // la rama de arriba reinicia la cuenta.
            let libre = self.libre_desde.get_or_insert_with(Instant::now).elapsed();
            if libre < CALMA_PAUSA {
                return (dirs, Some(CALMA_PAUSA - libre));
            }
            self.tras_pausa = false;
            self.libre_desde = None;
        }
        let mut reintento: Option<Duration> = None;
        let mut pendiente = |d: Duration| reintento = Some(reintento.map_or(d, |r| r.min(d)));

        // ── Fase A.1: claves + temporales (y su nombre base) ────────────────────
        let recorrido = recorrer(&self.dir, &self.idx);
        dirs = recorrido.dirs;
        let bases_temp: HashSet<u64> = recorrido.temporales.iter().map(|(k, _)| *k).collect();
        // Lo que cuenta como "presente" para podar el índice son los ficheros
        // sin temporal: ni los temporales ni el final cuyo temporal sigue ahí.
        let presentes: HashSet<u64> = recorrido.claves.into_iter().filter(|k| !bases_temp.contains(k)).collect();
        let ahora = segundos_epoch() as i64;
        let settle = SETTLE as i64;
        let mut cambiado = false;
        // ¿Hay algo aún escribiéndose? Un temporal con escritura reciente es una descarga en
        // curso; uno quieto (pausada, abortada) no retiene nada.
        let mut en_curso = recorrido.temporales.iter().any(|(_, s)| (0..settle).contains(&s.edad(ahora)));

        // ── Fase A.2: clasificar lo que no coincide con el índice ──────────────
        let mut a_hashear = vec![];
        let mut grandes = vec![];
        let mut ejecutables = vec![];
        for (f, k, sig) in recorrido.cambiados {
            if bases_temp.contains(&k) {
                continue; // su temporal sigue ahí: la descarga no ha terminado
            }
            if cola::analisis_ignorado(&f) {
                continue; // sin marcar: si se deja de ignorar, cuenta como nuevo
            }
            let edad = sig.edad(ahora);
            if edad < 0 {
                // mtime en el futuro (reloj desajustado, extraído con fechas raras): no
                // asienta nunca por edad; se reintenta al ritmo lento.
                pendiente(RED_SEGURIDAD);
                continue;
            }
            if edad < settle {
                // Aún escribiéndose. El debounce (3 s) es más corto que SETTLE, así que
                // una descarga recién cerrada cae SIEMPRE aquí y no llega otro evento:
                // se vuelve justo cuando asienta.
                pendiente(Duration::from_secs((settle - edad) as u64 + 1));
                en_curso = true;
                continue;
            }
            let sz = sig.tam;
            // Lo que ClamAV no admite de una pieza, solo si es un ZIP que se pueda partir.
            let cabe = sz < ajustes.max_bytes && (sz <= TOPE_FICHERO || ajustes.tandas && motor::es_zip(&f, sz));
            if self.hay_motor && sz > 0 && cabe {
                a_hashear.push((f, k, sig));
                continue;
            }
            self.idx.insert(k, sig);
            cambiado = true;
            let lanzable = self.sembrado && es_lanzable(&f);
            if self.sembrado && self.hay_motor && !cabe {
                cola::registrar_sin_analizar(&f, if sz < ajustes.max_bytes { Motivo::Limite } else { Motivo::Peso }.into(), 0);
                grandes.push((f.clone(), sz));
            }
            if lanzable {
                ejecutables.push(f);
            }
        }

        // Enlazar: lo listo espera a la descarga en curso para compartir un `clamscan`.
        // Antes de hashear, para no rehashear en cada revisión. El fin de la descarga
        // despierta por inotify; SEGUIMIENTO solo cubre una que se pare sin terminar.
        if ajustes.enlazar && !a_hashear.is_empty() && en_curso {
            let espera = self.enlace_desde.get_or_insert_with(Instant::now).elapsed();
            if espera < ENLACE_TOPE {
                pendiente(SEGUIMIENTO.min(ENLACE_TOPE - espera));
                a_hashear.clear();
            }
        }
        if !a_hashear.is_empty() {
            self.enlace_desde = None;
        }

        let hashes = if a_hashear.is_empty() {
            Some(vec![])
        } else {
            hashear_en_segundo_plano(a_hashear.iter().map(|(f, _, _)| f.clone()).collect())
        };
        olvidar_retirados(&mut self.analizados);
        // (ruta, hash de contenido) de lo que va a clamscan.
        let mut lote: Vec<(PathBuf, u64, Option<u64>)> = vec![];
        let mut ilegibles = vec![];
        for (i, (f, k, sig)) in a_hashear.into_iter().enumerate() {
            // Sin hilo (`None`) no se sabe nada; `Some(None)`, no se pudo leer.
            let hash = hashes.as_ref().map(|h| h.get(i).copied().flatten());
            if hash.flatten().is_some_and(|h| self.analizados.contains(&h)) {
                self.idx.insert(k, sig); // contenido ya analizado: marcar y saltar
                cambiado = true;
                continue;
            }
            if hash == Some(None) {
                // No se pudo leer para el hash: clamscan, que corre como el mismo usuario,
                // tampoco podrá. Cuenta como fallo sin cargar la base (~1 GB, ~5 s).
                ilegibles.push(f);
                continue;
            }
            // Un aviso por fichero y proceso: con el motor roto no se marca idx y sin
            // este freno el mismo .exe avisaría en cada barrido.
            if self.sembrado && es_lanzable(&f) && self.avisados.get(&f) != Some(&sig) {
                self.avisados.insert(f.clone(), sig);
                ejecutables.push(f.clone());
            }
            lote.push((f, sig.tam, hash.flatten()));
        }

        // Podar lo que ya no existe (o que vuelve a tener su temporal al lado).
        let antes = (self.idx.len(), self.fallos.len());
        self.idx.retain(|k, _| presentes.contains(k));
        self.fallos.retain(|f, _| presentes.contains(&clave(ruta_bytes(f))));
        cambiado |= self.idx.len() != antes.0;
        self.fallos_sucios |= self.fallos.len() != antes.1;

        self.avisar_grandes(&grandes);
        self.avisar_ejecutables(&ejecutables);

        let mut agotados: Vec<(PathBuf, Incierto)> = vec![];
        if !ilegibles.is_empty() {
            log(&format!("descargas: {} archivo(s) no se pueden leer; no se lanza el antivirus para ellos", ilegibles.len()));
            let (a, quedan) = self.contar_fallos(&ilegibles, ajustes.reintentos);
            agotados.extend(a.into_iter().map(|f| (f, Motivo::Error.into())));
            if quedan {
                pendiente(RED_SEGURIDAD);
            }
        }

        // ── Fase B: UN clamscan por lote, interrumpible ─────────────────────────
        lote.retain(|(f, _, _)| f.is_file());
        if lote.is_empty() {
            cola::fin_automaticos(false); // lo que quedó en cola en una pausa ya no está
        }
        if !lote.is_empty() {
            let contenidos: Vec<Option<u64>> = lote.iter().map(|(_, _, h)| *h).collect();
            let lote: Vec<(PathBuf, u64)> = lote.into_iter().map(|(f, t, _)| (f, t)).collect();
            let motor::Analisis { hechos, amenazas, inciertos, fallidos, .. } = self.analizar(&lote, &ajustes);
            let lote: Vec<PathBuf> = lote.into_iter().map(|(f, _)| f).collect();
            for f in &hechos {
                self.fallos_sucios |= self.fallos.remove(f).is_some();
            }
            // Como los agotados: al índice, nunca su hash.
            for (f, i) in &inciertos {
                cola::registrar_sin_analizar(f, *i, 0);
                self.fallos_sucios |= self.fallos.remove(f).is_some();
                if let Some(sig) = firma(f) {
                    self.idx.insert(clave(ruta_bytes(f)), sig);
                }
            }
            let mut agotados_lote = inciertos.len();
            if !fallidos.is_empty() {
                let (a, _) = self.contar_fallos(&fallidos, ajustes.reintentos);
                agotados_lote += a.len();
                agotados.extend(a.into_iter().map(|f| (f, Motivo::Error.into())));
            }
            agotados.extend(inciertos);
            if hechos.len() + agotados_lote < lote.len() {
                // Cortado por una pausa → se retoma tras la calma; motor roto → ritmo lento.
                if motivo_pausa(&ajustes).is_some() || cola::forzado_trabajando() {
                    self.tras_pausa = true;
                    pendiente(REVISION_PAUSA);
                } else {
                    pendiente(RED_SEGURIDAD);
                }
            }
            let con_amenaza: HashSet<&PathBuf> = amenazas.iter().map(|a| &a.ruta).collect();
            for f in hechos.iter().filter(|f| !con_amenaza.contains(f)) {
                cola::registrar_limpio(f);
            }
            let detecciones: Vec<String> = amenazas
                .iter()
                .filter(|a| cola::registrar_amenaza(a, Some(&self.dir), false))
                .map(|a| match &a.interno {
                    Some(i) => format!("{} ({i}): {} [{}]", a.ruta.display(), a.firma, a.origen),
                    None => format!("{}: {} [{}]", a.ruta.display(), a.firma, a.origen),
                })
                .collect();
            if !detecciones.is_empty() {
                let g = Grupo {
                    evento: "descargas.malware",
                    urgencia: "critical",
                    tmo_ms: 0,
                    titulo: "Malware detectado en Descargas",
                    plural: "amenazas detectadas en Descargas",
                    prefijo: "",
                    sufijo: " — NO lo ejecutes.",
                };
                let (items, total) = items_malware(&detecciones);
                let (t, c) = formatear(&g, &items, total);
                notificar(self.salida, g.evento, g.urgencia, &t, &c, g.tmo_ms);
            }
            if !hechos.is_empty() {
                for f in lote.iter().filter(|f| hechos.contains(*f)) {
                    let Some(sig) = firma(f) else { continue };
                    self.idx.insert(clave(ruta_bytes(f)), sig);
                    cambiado = true;
                }
                let mut nuevos = String::new();
                for h in contenidos_limpios(&lote, &contenidos, &hechos, &con_amenaza) {
                    if self.analizados.insert(h) {
                        nuevos.push_str(&format!("{h:016x}\n"));
                    }
                }
                if !nuevos.is_empty() && self.persistir {
                    let _cerrojo = retirados();
                    let _ = fs::OpenOptions::new()
                        .create(true)
                        .append(true)
                        .open(&self.hash_file)
                        .and_then(|mut f| f.write_all(nuevos.as_bytes()));
                }
            }
        }

        cola::guardar();
        cambiado |= !agotados.is_empty();
        if ajustes.avisar_sin_analizar {
            self.avisar_sin_analizar(&agotados);
        }
        if cambiado {
            self.guardar_indice();
        }
        if self.fallos_sucios {
            self.guardar_fallos();
        }
        self.valvula_hashes();
        self.sembrado = true;
        (dirs, reintento)
    }

    /// Apunta un intento fallido a cada fichero. Devuelve los que agotaron los reintentos
    /// (ya marcados en el índice) y si queda alguno por reintentar.
    fn contar_fallos(&mut self, fallidos: &[PathBuf], reintentos: u32) -> (Vec<PathBuf>, bool) {
        let mut agotados = vec![];
        let mut quedan = false;
        for f in fallidos {
            self.fallos_sucios = true;
            let Some(sig) = firma(f) else {
                self.fallos.remove(f); // ya no existe
                continue;
            };
            let e = self.fallos.entry(f.clone()).or_insert((sig, 0));
            if e.0 != sig {
                *e = (sig, 0); // ha cambiado: es otro fichero, cuenta de cero
            }
            e.1 += 1;
            cola::registrar_sin_analizar(f, Motivo::Error.into(), e.1 - 1);
            // El primer intento no es un reintento: falla `reintentos + 1` veces.
            if e.1 > reintentos {
                // Se marca SOLO en el índice (mtime|tamaño), nunca su hash: si el fichero
                // cambia, vuelve a analizarse; y ese contenido no queda sellado como
                // limpio para otra copia.
                self.fallos.remove(f);
                self.idx.insert(clave(ruta_bytes(f)), sig);
                agotados.push(f.clone());
                log(&format!("descargas: {} agotó los reintentos; queda marcado sin analizar", nombre_de(f)));
            } else {
                quedan = true;
            }
        }
        (agotados, quedan)
    }

    /// `download-reintentos.json`. Sin contadores no queda fichero: borrarlo es el estado vacío.
    fn guardar_fallos(&mut self) {
        self.fallos_sucios = false;
        if !self.persistir {
            return;
        }
        if self.fallos.is_empty() {
            let _ = fs::remove_file(&self.fallos_file);
            return;
        }
        let tmp = self.fallos_file.with_extension("tmp");
        if fs::write(&tmp, fallos_a_json(&self.fallos).to_string()).is_ok() {
            let _ = fs::rename(&tmp, &self.fallos_file);
        }
    }

    /// Analiza el lote, o nada si no es el momento: `barrer` lo ve sin analizar y vuelve.
    fn analizar(&mut self, lote: &[(PathBuf, u64)], ajustes: &AjustesDl) -> motor::Analisis {
        // El hash de arriba puede haber tardado (ficheros grandes): si en ese rato se abrió
        // un juego, ni se lanza. Cargar la base son ~1 GB que el juego necesita.
        let pausado = || motivo_pausa(ajustes).is_some();
        if pausado() || cola::forzado_trabajando() {
            return Default::default();
        }
        // Sin ~1,5 GB libres, cargar la base empujaría a swap o al OOM-killer lo que esté
        // abierto (también un juego que AGS aún no haya detectado). Se aplaza sin gastar
        // reintentos. Lo que resuelva VirusTotal no la necesita: se mira después.
        let falta_ram = AtomicBool::new(false);
        let hay_ram = || {
            let falta = ram("MemAvailable").is_some_and(|l| l < RAM_MINIMA);
            falta_ram.store(falta, Ordering::Relaxed);
            !falta
        };
        let ctrl = ControlAuto::nuevo(lote, &pausado, &hay_ram);
        let a = motor::analizar(lote, ajustes.tandas, &ctrl);
        let falta_ram = falta_ram.into_inner();
        if falta_ram && !self.avisado_ram {
            log("descargas: menos de 1,5 GB de RAM disponible; el análisis de ClamAV se aplaza");
        }
        self.avisado_ram = falta_ram;
        cola::pausa_automaticos(motivo_pausa(ajustes));
        cola::fin_automaticos(a.cortado);
        if a.sin_firmas && !self.avisado_motor {
            self.avisado_motor = true;
            avisar_sin_firmas(self.salida, "antivirus.sin-firmas", "critical", "Antivirus sin base de firmas",
                "ClamAV no puede analizar las descargas. Hasta que se actualicen las firmas NO se dan por analizadas.");
        }
        a
    }

    /// Ficheros que quedan sin analizar. Lleva botón lo que un análisis forzado podría
    /// resolver: el que falló y el que no cupo en el tiempo de los automáticos.
    fn avisar_sin_analizar(&self, agotados: &[(PathBuf, Incierto)]) {
        const EVENTO: &str = "descargas.sin-analizar";
        if agotados.is_empty() {
            return;
        }
        if agotados.len() > 4 {
            notificar(self.salida, EVENTO, "normal",
                &format!("{} archivos de Descargas sin analizar", agotados.len()),
                "El antivirus no pudo revisarlos enteros: no los des por limpios.", 15000);
            return;
        }
        let scan = home().join(".config/hypr/scripts/scan-file.sh");
        for (f, motivo) in agotados {
            let nombre = nombre_de(f);
            let cuerpo = match (motivo.motivo, motivo.parcial) {
                (Motivo::Cancelado, _) => continue,
                (Motivo::Error, _) => format!("El antivirus no pudo analizar {nombre} y se agotaron los reintentos."),
                (_, Some(n)) => format!("{nombre}: {n} archivo(s) de dentro no se pudieron revisar."),
                (m, _) => format!("{nombre}: {}", cola::explicar_motivo(m)),
            };
            if matches!(motivo.motivo, Motivo::Error | Motivo::Tiempo) && es_ejecutable(&scan) {
                let (salida, f, scan) = (self.salida, f.clone(), scan.clone());
                let _ = std::thread::Builder::new().spawn(move || {
                    if aviso_con_boton(salida, EVENTO, "normal", "Archivo sin analizar", &cuerpo, 45000,
                        "scan", "Volver a analizar", None)
                    {
                        let _ = Command::new(&scan).arg(&f).status();
                    }
                });
            } else {
                notificar(self.salida, EVENTO, "normal", "Archivo sin analizar", &cuerpo, 15000);
            }
        }
    }

    fn avisar_grandes(&self, grandes: &[(PathBuf, u64)]) {
        // Botón por fichero hasta 4; más, resumen (descomprimir un juego suelta muchos).
        if grandes.len() > 4 {
            notificar(self.salida, "descargas.archivo-grande", "normal",
                &format!("{} archivos grandes sin analizar", grandes.len()),
                "Superan el tope de auto-análisis. Escanéalos desde Ajustes › Seguridad.", 15000);
            return;
        }
        let scan = home().join(".config/hypr/scripts/scan-file.sh");
        for (f, sz) in grandes {
            let nombre = nombre_de(f);
            let mb = sz / 1_048_576;
            if es_ejecutable(&scan) {
                let (salida, f, scan) = (self.salida, f.clone(), scan.clone());
                let cuerpo = format!("{nombre} ({mb} MB) supera el tope de auto-análisis. Escanéalo aquí o en Ajustes › Seguridad.");
                let _ = std::thread::Builder::new().spawn(move || {
                    if aviso_con_boton(salida, "descargas.archivo-grande", "normal", "Archivo grande sin analizar",
                        &cuerpo, 45000, "scan", "Escanear igualmente", None)
                    {
                        let _ = Command::new(&scan).arg(&f).status();
                    }
                });
            } else {
                notificar(self.salida, "descargas.archivo-grande", "normal", "Archivo grande sin analizar",
                    &format!("{nombre} ({mb} MB) — escanéalo desde Ajustes › Seguridad."), 12000);
            }
        }
    }

    fn avisar_ejecutables(&self, ejecutables: &[PathBuf]) {
        if ejecutables.len() > 4 {
            let carpeta = ejecutables[0]
                .parent()
                .and_then(|p| p.file_name())
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            notificar(self.salida, "descargas.ejecutable-nuevo", "normal",
                &format!("{} ejecutables nuevos en Descargas", ejecutables.len()),
                &format!("En {carpeta}/ y otros. Revísalos antes de ejecutarlos (juego, instalador o crack)."), 15000);
            return;
        }
        let aislado = home().join(".config/hypr/scripts/run-untrusted.sh");
        for f in ejecutables {
            let cuerpo = format!("{} — verifícalo antes de lanzarlo.", nombre_de(f));
            if self.cfg.activo("sandboxLaunch") && es_ejecutable(&aislado) {
                let (salida, f, aislado) = (self.salida, f.clone(), aislado.clone());
                let _ = std::thread::Builder::new().spawn(move || {
                    if aviso_con_boton(salida, "descargas.ejecutable-nuevo", "normal", "Ejecutable nuevo en Descargas",
                        &cuerpo, 45000, "launch", "Lanzar aislado", None)
                    {
                        let _ = Command::new(&aislado).arg(&f).status();
                    }
                });
            } else {
                notificar(self.salida, "descargas.ejecutable-nuevo", "normal", "Ejecutable nuevo en Descargas", &cuerpo, 12000);
            }
        }
    }

    fn guardar_indice(&self) {
        if !self.persistir {
            return;
        }
        let tmp = self.idx_file.with_extension("tmp");
        if fs::write(&tmp, indice_a_bytes(&self.idx)).is_ok() {
            let _ = fs::rename(&tmp, &self.idx_file);
        }
    }

    /// download-hashes es append-only (~17 B/entrada): pasados 10 MB se quedan las
    /// 100 últimas. Tope duro, no rutina.
    fn valvula_hashes(&mut self) {
        if !self.persistir || fs::metadata(&self.hash_file).map(|m| m.len()).unwrap_or(0) <= 10 * 1024 * 1024 {
            return;
        }
        let _cerrojo = retirados();
        let todo = fs::read_to_string(&self.hash_file).unwrap_or_default();
        let lineas: Vec<&str> = todo.lines().filter(|l| !l.is_empty()).collect();
        let ultimas = &lineas[lineas.len().saturating_sub(100)..];
        let tmp = self.hash_file.with_extension("tmp");
        if fs::write(&tmp, ultimas.join("\n") + "\n").is_ok() && fs::rename(&tmp, &self.hash_file).is_ok() {
            self.analizados = ultimas.iter().filter_map(|s| u64::from_str_radix(s.trim(), 16).ok()).collect();
        }
    }
}

fn nombre_de(f: &Path) -> String {
    f.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

fn es_ejecutable(p: &Path) -> bool {
    p.is_file() && unsafe { libc::access(c_ruta(p).as_ptr(), libc::X_OK) } == 0
}

/// El antivirus NUNCA actualiza firmas por su cuenta: solo avisa, con botón. No bloquea.
pub fn avisar_sin_firmas(salida: Salida, evento: &'static str, urgencia: &'static str, titulo: &'static str, cuerpo: &str) {
    let script = home().join(".config/hypr/scripts/actualizar-firmas.sh");
    if !es_ejecutable(&script) {
        notificar(salida, evento, urgencia, titulo, &format!("{cuerpo} Ejecuta 'sudo freshclam'."), 0);
        return;
    }
    let cuerpo = cuerpo.to_string();
    let _ = std::thread::Builder::new().spawn(move || {
        if aviso_con_boton(salida, evento, urgencia, titulo, &cuerpo, 60000, "update", "Actualizar firmas",
            Some(Duration::from_secs(120)))
        {
            let _ = Command::new(&script).status();
        }
    });
}

// ── Bucle: inotify como despertador ───────────────────────────────────────────

struct Despertador {
    fd: i32,
}

impl Despertador {
    fn nuevo() -> Option<Self> {
        let fd = unsafe { libc::inotify_init1(libc::IN_CLOEXEC | libc::IN_NONBLOCK) };
        (fd >= 0).then_some(Despertador { fd })
    }

    /// Añadir un watch a un directorio ya vigilado devuelve el mismo: reponer todos
    /// en cada barrido cubre las subcarpetas creadas después (el punto ciego de
    /// `inotifywait -r`, que obligó a barrer con find).
    /// false si el kernel negó algún watch por límite (`ENOSPC`/`ENOMEM`): esa carpeta
    /// quedaría ciega y el bucle vuelve a la red de seguridad corta. Una carpeta borrada
    /// entre el barrido y el watch (`ENOENT`) no cuenta: ya no hay nada que vigilar.
    fn vigilar(&self, dirs: &[PathBuf]) -> bool {
        let m = libc::IN_CREATE | libc::IN_CLOSE_WRITE | libc::IN_MOVED_TO | libc::IN_MOVED_FROM | libc::IN_DELETE;
        let mut completo = true;
        for d in dirs {
            if unsafe { libc::inotify_add_watch(self.fd, c_ruta(d).as_ptr(), m) } < 0 {
                let e = std::io::Error::last_os_error().raw_os_error();
                completo &= !matches!(e, Some(libc::ENOSPC) | Some(libc::ENOMEM));
            }
        }
        completo
    }

    /// Espera hasta `plazo`; true si hubo eventos (y los vacía).
    fn esperar(&self, plazo: Duration) -> bool {
        let mut pfd = libc::pollfd { fd: self.fd, events: libc::POLLIN, revents: 0 };
        let r = unsafe { libc::poll(&mut pfd, 1, plazo.as_millis().min(i32::MAX as u128) as i32) };
        if r <= 0 {
            return false;
        }
        let mut buf = [0u8; 16 * 1024];
        while unsafe { libc::read(self.fd, buf.as_mut_ptr().cast(), buf.len()) } > 0 {}
        true
    }
}

pub fn correr(salida: Salida) {
    // El más caro del arranque (hash + ClamAV de lo nuevo), así que es el último de
    // eventd (t=13, antes 60: issue #367). Lo descargado mientras espera lo ve igual el
    // primer barrido, y el hash ya corre con nice 19 + E/S idle y clamscan con nice/ionice.
    std::thread::sleep(DELAY);
    let Some(dir) = carpeta_descargas(&home()) else { return };
    let mut e = Escaner::nuevo(salida, dir.clone());
    let despertador = Despertador::nuevo();
    let (mut dirs, mut reintento) = e.barrer();
    devolver_memoria();
    let Some(d) = despertador else {
        // Sin inotify: sondeo clásico de 30 s.
        loop {
            std::thread::sleep(Duration::from_secs(30));
            e.barrer();
            devolver_memoria();
        }
    };
    // Barrer es la parte cara (recorre y hace stat de TODO el árbol): solo se barre si
    // inotify avisó de un cambio o si el barrido anterior dejó algo pendiente (pausa,
    // fichero aún asentándose, lote sin analizar). Sin nada de eso el hilo queda
    // bloqueado en poll() hasta RED_LARGA.
    loop {
        // La raíz SIEMPRE: un barrido en pausa o con el escáner apagado no recorre nada
        // y devuelve la lista vacía; sin ella, lo descargado al salir de la pausa no
        // despertaría a nadie.
        let vigilado = d.vigilar(std::slice::from_ref(&dir)) & d.vigilar(&dirs);
        let mut plazo = reintento.unwrap_or(RED_LARGA);
        if !vigilado {
            plazo = plazo.min(RED_SEGURIDAD);
        }
        if d.esperar(plazo) {
            // Debounce: extraer un juego son miles de eventos. Calma de 3 s, tope 30 s
            // (una descarga larga escribe sin parar).
            let t0 = Instant::now();
            while d.esperar(DEBOUNCE) && t0.elapsed() < DEBOUNCE_TOPE {}
        }
        (dirs, reintento) = e.barrer();
        devolver_memoria();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(s: &str) -> PathBuf {
        PathBuf::from(s)
    }

    #[test]
    fn temporales() {
        assert!(es_temporal(&p("/d/juego.zip.PART")));
        assert!(es_temporal(&p("/d/x.crdownload")));
        assert!(es_temporal(&p("/d/peli.mkv.!qB")));
        assert!(!es_temporal(&p("/d/x.zip")));
        assert_eq!(sin_extension(b"/d/juego.zip.part"), b"/d/juego.zip");
        assert_eq!(sin_extension(b"/d/sin"), b"/d/sin");
    }

    fn carpeta_de_prueba(nombre: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("eventd-test-{nombre}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn rutas_no_utf8_sobreviven() {
        // "Instalaci\xf3n.exe" en Latin-1: no es UTF-8 válido.
        let dir = carpeta_de_prueba("utf8");
        let mut nombre = b"Instalaci".to_vec();
        nombre.extend_from_slice(b"\xf3n.exe");
        let f = dir.join(OsString::from_vec(nombre));
        fs::write(&f, b"MZ").unwrap();
        let r = recorrer(&dir, &HashMap::new());
        assert_eq!(r.cambiados.len(), 1);
        let (ruta, k, _) = &r.cambiados[0];
        assert_eq!(ruta, &f, "la ruta recorrida es la de `Path::join`");
        assert!(ruta.is_file(), "la ruta recorrida tiene que seguir existiendo");
        assert_eq!(*k, clave(ruta_bytes(&f)));
        assert!(es_lanzable(ruta));
        assert!(crate::xxh64::fichero(ruta).is_some());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn recorrido_solo_materializa_lo_cambiado() {
        let dir = carpeta_de_prueba("recorrido");
        fs::create_dir_all(dir.join("sub")).unwrap();
        for f in ["igual.txt", "nuevo.txt", "sub/hondo.txt", "juego.zip.part"] {
            fs::write(dir.join(f), b"x").unwrap();
        }
        let sig = |f: &str| Firma::de(&fs::symlink_metadata(dir.join(f)).unwrap());
        let idx = HashMap::from([(clave(ruta_bytes(&dir.join("igual.txt"))), sig("igual.txt"))]);
        let r = recorrer(&dir, &idx);
        let mut cambiados: Vec<PathBuf> = r.cambiados.into_iter().map(|(f, _, _)| f).collect();
        cambiados.sort();
        assert_eq!(cambiados, vec![dir.join("nuevo.txt"), dir.join("sub/hondo.txt")]);
        assert_eq!(r.claves.len(), 3, "los temporales no cuentan como fichero");
        assert_eq!(r.temporales.iter().map(|(k, _)| *k).collect::<Vec<_>>(), vec![clave(ruta_bytes(&dir.join("juego.zip")))]);
        assert_eq!(r.dirs.len(), 2);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn indice_ida_y_vuelta_y_formatos_rotos() {
        let idx = HashMap::from([(7u64, Firma { mtime: -3, tam: 42 }), (u64::MAX, Firma { mtime: 1_700_000_000, tam: 0 })]);
        let b = indice_a_bytes(&idx);
        assert_eq!(b.len(), 8 + 2 * INDICE_REGISTRO);
        assert_eq!(indice_de(&b), Some(idx));
        assert_eq!(indice_de(INDICE_CABECERA), Some(HashMap::new()));
        assert_eq!(indice_de(&b[..b.len() - 1]), None, "registro cortado");
        assert_eq!(indice_de(b"1700000000|42|/d/x.zip\n"), None, "formato de texto viejo");
        assert_eq!(indice_de(b""), None);
    }

    #[test]
    fn hashes_validos_o_nada() {
        assert_eq!(hashes_de(b"00000000000000ff\n\nABCDEF0123456789\n"), Some(HashSet::from([0xff, 0xabcdef0123456789])));
        assert_eq!(hashes_de(b""), Some(HashSet::new()));
        assert_eq!(hashes_de(b"00000000000000ff\nbasura\n"), None);
        assert_eq!(hashes_de(b"\xff\xfe"), None);
    }

    #[test]
    fn cache_invalida_se_borra() {
        let dir = carpeta_de_prueba("cache");
        let f = dir.join("download-index");
        assert_eq!(cargar_cache(&f, true, indice_de), None, "sin fichero no hay caché");
        fs::write(&f, b"1700000000|42|/d/x.zip\n").unwrap();
        assert_eq!(cargar_cache(&f, false, indice_de), None);
        assert!(f.exists(), "con --simular no se borra nada");
        assert_eq!(cargar_cache(&f, true, indice_de), None);
        assert!(!f.exists(), "la caché que no se entiende se borra");
        fs::write(&f, indice_a_bytes(&HashMap::new())).unwrap();
        assert_eq!(cargar_cache(&f, true, indice_de), Some(HashMap::new()));
        assert!(f.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn nunca_se_sella_el_contenido_de_algo_con_amenaza() {
        let lote = [p("/d/limpio"), p("/d/virus"), p("/d/copia-del-virus"), p("/d/ilegible"), p("/d/pendiente")];
        let contenidos = [Some(1), Some(2), Some(2), None, Some(5)];
        let hechos = lote[..4].iter().cloned().collect();
        // El motor puede nombrar solo una de dos copias: tampoco se sella por la otra.
        assert_eq!(contenidos_limpios(&lote, &contenidos, &hechos, &HashSet::from([&lote[1]])), [1]);
    }

    #[test]
    fn un_analisis_forzado_con_amenaza_retira_el_sello() {
        let dir = carpeta_de_prueba("retirar");
        let f = dir.join("download-hashes");
        fs::write(&f, "00000000000000ff\n00000000000000aa\n").unwrap();
        retirar_sello(&f, 0xff);
        assert_eq!(hashes_de(&fs::read(&f).unwrap()), Some(HashSet::from([0xaa])));
        let mut en_memoria = HashSet::from([0xff, 0xaa]);
        olvidar_retirados(&mut en_memoria);
        assert_eq!(en_memoria, HashSet::from([0xaa]), "el escáner en marcha también lo olvida");
        retirar_sello(&dir.join("no-existe"), 0xff);
        assert!(!dir.join("no-existe").exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn lanzables_por_extension() {
        assert!(extension_lanzable(&p("/d/Setup.EXE")));
        assert!(extension_lanzable(&p("/d/app.AppImage")));
        assert!(!extension_lanzable(&p("/d/foto.png")));
    }

    #[test]
    fn cache_de_antes_de_los_limites_se_descarta() {
        let dir = carpeta_de_prueba("sellado");
        let (idx, hashes) = (dir.join("download-index"), dir.join("download-hashes"));
        fs::write(&idx, b"GGDIDX1\n").unwrap();
        fs::write(&hashes, b"00000000000000ff\n").unwrap();
        descartar_sellado_viejo(&idx, &hashes);
        assert!(!idx.exists() && !hashes.exists());
        fs::write(&idx, INDICE_CABECERA).unwrap();
        fs::write(&hashes, b"00000000000000ff\n").unwrap();
        descartar_sellado_viejo(&idx, &hashes);
        assert!(idx.exists() && hashes.exists(), "solo una vez");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn ajustes() {
        let v = |s: &str| serde_json::from_str::<serde_json::Value>(s).unwrap();
        let a = ajustes_de(&v("{}"));
        assert_eq!(a, AjustesDl {
            pausa_ahorro: true, pausa_bateria: false, pausa_juego: true, max_bytes: (8.0 * GIB) as u64,
            reintentos: 1, avisar_sin_analizar: true, enlazar: true, tandas: true, ahorro_forzados: true,
        });
        assert!(!ajustes_de(&v(r#"{"dlLinkDownloads": false}"#)).enlazar);
        assert_eq!(ajustes_de(&v(r#"{"dlMaxRetries": 3}"#)).reintentos, 3);
        assert_eq!(ajustes_de(&v(r#"{"dlMaxRetries": 0}"#)).reintentos, 0);
        assert_eq!(ajustes_de(&v(r#"{"dlMaxRetries": 3, "dlRetryEnabled": false}"#)).reintentos, 0);
        assert_eq!(ajustes_de(&v(r#"{"dlMaxRetries": -2}"#)).reintentos, 1);
        assert!(!ajustes_de(&v(r#"{"dlNotifyUnscanned": false}"#)).avisar_sin_analizar);
        assert!(!ajustes_de(&v(r#"{"dlPauseInPowerSave": false}"#)).pausa_ahorro);
        let a = ajustes_de(&v(r#"{"dlPauseWhileGaming": false, "dlMaxScanGB": 2.5, "dlPauseOnBattery": true}"#));
        assert!(!a.pausa_juego && a.pausa_bateria);
        assert_eq!(a.max_bytes, (2.5 * GIB) as u64);
        // Basura → valores por defecto (juego activada).
        assert!(ajustes_de(&v(r#"{"dlPauseWhileGaming": "no"}"#)).pausa_juego);
        assert_eq!(ajustes_de(&v(r#"{"dlMaxScanGB": 0}"#)).max_bytes, (8.0 * GIB) as u64);
        // El 1 de fábrica de antes no es una elección; el de ahora, sí.
        assert_eq!(ajustes_de(&v(r#"{"dlMaxScanGB": 1}"#)).max_bytes, (8.0 * GIB) as u64);
        assert_eq!(ajustes_de(&v(r#"{"dlMaxScanGB": 1, "dlMaxScanElegido": true}"#)).max_bytes, GIB as u64);
        assert!(!ajustes_de(&v(r#"{"avAhorroForzados": false}"#)).ahorro_forzados);
        assert!(!ajustes_de(&v(r#"{"avTandasZip": false}"#)).tandas);
    }

    #[test]
    fn reintentos_en_json_ida_y_vuelta() {
        let mut fallos = HashMap::new();
        fallos.insert(p("/d/normal: con raro|.zip"), (Firma { mtime: 1_700_000_000, tam: 42 }, 1));
        let latin1 = PathBuf::from(OsString::from_vec(b"/d/Instalaci\xf3n.exe".to_vec()));
        fallos.insert(latin1.clone(), (Firma { mtime: -5, tam: 0 }, 3));
        let texto = fallos_a_json(&fallos).to_string();
        let v: serde_json::Value = serde_json::from_str(&texto).unwrap();
        assert_eq!(fallos_de_json(&v), Some(fallos));
        assert!(texto.contains("rutaHex"), "lo no UTF-8 va en hex");
        // Una sola entrada a medias invalida el fichero entero (y `cargar_cache` lo borra).
        let v: serde_json::Value = serde_json::from_str(r#"{"archivos":[{"ruta":"/x","mtime":1,"tamano":1,"fallos":1},{"rutaHex":"zz","mtime":1,"tamano":1,"fallos":1}]}"#).unwrap();
        assert_eq!(fallos_de_json(&v), None);
        assert_eq!(fallos_de_json(&serde_json::Value::Null), None);
        assert_eq!(fallos_de_json(&serde_json::json!({"archivos": []})), Some(HashMap::new()));
    }

    #[test]
    fn meminfo() {
        let t = "MemTotal:       16314464 kB\nMemFree:  100 kB\nMemAvailable:    1048576 kB\n";
        assert_eq!(meminfo_bytes(t, "MemTotal"), Some(16314464 * 1024));
        assert_eq!(meminfo_bytes(t, "MemAvailable"), Some(1024 * 1024 * 1024));
        assert!(meminfo_bytes(t, "MemAvailable").unwrap() < RAM_MINIMA);
        assert_eq!(meminfo_bytes(t, "Mem"), None, "no casa por prefijo");
        assert_eq!(meminfo_bytes("MemTotal: x kB", "MemTotal"), None);
    }

    #[test]
    fn umbral_truncado() {
        let v = |s: &str| serde_json::from_str::<serde_json::Value>(s).unwrap();
        assert_eq!(umbral_de(&v(r#"{"thresholdPct": 20}"#)), 20);
        assert_eq!(umbral_de(&v(r#"{"thresholdPct": 12.9}"#)), 12);
        assert_eq!(umbral_de(&v(r#"{"thresholdPct": "20"}"#)), 15);
        assert_eq!(umbral_de(&v("{}")), 15);
    }

    #[test]
    fn baterias() {
        assert!(es_bateria_del_sistema(None, None));
        assert!(es_bateria_del_sistema(None, Some("")));
        assert!(es_bateria_del_sistema(Some("System"), Some("Battery")));
        assert!(!es_bateria_del_sistema(Some("Device"), Some("Battery")));
        assert!(!es_bateria_del_sistema(None, Some("Mains")));
    }

    #[test]
    fn dos_baterias_suman() {
        let b = |cifras, pct| Bateria { cifras, capacidad: Some(pct) };
        let e = |ahora, llena, pct| b(Some(("energy", ahora, llena)), pct);
        assert_eq!(porcentaje_conjunto(&[]), None);
        assert_eq!(porcentaje_conjunto(&[e(10, 100, 12)]), Some(12), "con una manda capacity");
        assert_eq!(porcentaje_conjunto(&[e(1, 20, 5), e(70, 80, 88)]), Some(71), "pesa lo que cabe");
        let mezcla = [e(1, 20, 5), b(Some(("charge", 70, 80)), 88)];
        assert_eq!(porcentaje_conjunto(&mezcla), Some(47), "unidades distintas: media");
        assert_eq!(porcentaje_conjunto(&[e(1, 20, 5), b(None, 88)]), Some(47));
    }

    #[test]
    fn malware_recortado_y_con_tope() {
        let larga = "x".repeat(400);
        let (items, total) = items_malware(&[larga.clone(), larga]);
        assert_eq!(total, 2);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].0.chars().count(), 300);
        assert_eq!(items[0].1, 2);
        let muchas: Vec<String> = (0..400).map(|i| format!("f{i}: Sig")).collect();
        let (items, total) = items_malware(&muchas);
        assert_eq!((items.len(), total), (300, 400));
    }
}
