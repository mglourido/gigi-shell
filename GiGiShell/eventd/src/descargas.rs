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
use std::ffi::OsString;
use std::fs;
use std::io::Write;
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant, SystemTime};

use crate::notif::{aviso_con_boton, formatear, log, notificar, recortar, Grupo, Salida};
use crate::sistema::{en_path, hay_juegos_abiertos, home, Config};

const DELAY: Duration = Duration::from_secs(60);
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
const CLAM_TOPE: u64 = 2_147_483_647;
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

    /// `"mtime|tamaño"`, el formato del índice en disco.
    fn leer(m: &[u8], s: &[u8]) -> Option<Self> {
        Some(Firma { mtime: std::str::from_utf8(m).ok()?.parse().ok()?, tam: std::str::from_utf8(s).ok()?.parse().ok()? })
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

/// Inverso de `fallos_a_json`. Una entrada ilegible se descarta (cuenta de cero).
pub fn fallos_de_json(v: &serde_json::Value) -> HashMap<PathBuf, (Firma, u32)> {
    let Some(archivos) = v.get("archivos").and_then(|a| a.as_array()) else { return HashMap::new() };
    archivos
        .iter()
        .filter_map(|e| {
            let sig = Firma { mtime: e.get("mtime")?.as_i64()?, tam: e.get("tamano")?.as_u64()? };
            let n = u32::try_from(e.get("fallos")?.as_u64()?).ok()?;
            Some((ruta_de_json(e)?, (sig, n)))
        })
        .collect()
}

fn termina_en_ci(p: &Path, sufijos: &[&str]) -> bool {
    let b = p.as_os_str().as_bytes().to_ascii_lowercase();
    sufijos.iter().any(|s| b.ends_with(s.as_bytes()))
}

pub fn es_temporal(p: &Path) -> bool {
    termina_en_ci(p, &[
        ".part", ".crdownload", ".download", ".opdownload", ".partial", ".tmp", ".temp", ".aria2",
        ".!qb", ".!ut", ".bc!", ".crswap",
    ])
}

/// `${f%.*}`: quita desde el ÚLTIMO punto de la ruta entera.
pub fn sin_extension(p: &Path) -> PathBuf {
    let b = p.as_os_str().as_bytes();
    let corte = b.iter().rposition(|&c| c == b'.').unwrap_or(b.len());
    PathBuf::from(OsString::from_vec(b[..corte].to_vec()))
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

/// Línea de clamscan `"/ruta: Firma FOUND"` → `"/ruta: Firma"`.
pub fn deteccion(linea: &str) -> Option<String> {
    let l = linea.strip_suffix(" FOUND")?;
    let (f, firma) = (l.split(": ").next()?, l.rsplit(": ").next()?);
    Some(format!("{f}: {firma}"))
}

/// Ficheros del lote que el motor analizó DE VERDAD: los que tienen su línea de
/// resultado completa (`ruta: OK` o `ruta: Firma FOUND`). Un `clamscan` con rc 2 por
/// un fichero desaparecido o ilegible analiza el resto igual, y uno cortado por una
/// pausa deja hechos los primeros: esos cuentan; lo demás se reintenta. Sobre BYTES,
/// como las rutas. Una última línea sin `\n` (proceso muerto a mitad) no cuenta.
pub fn analizados_en(salida: &[u8], lote: &[PathBuf]) -> HashSet<PathBuf> {
    let rutas: HashSet<&[u8]> = lote.iter().map(|f| ruta_bytes(f)).collect();
    let mut lineas: Vec<&[u8]> = salida.split(|&b| b == b'\n').collect();
    lineas.pop(); // lo que sigue al último \n: vacío o una línea a medias
    let mut hechos = HashSet::new();
    for l in lineas {
        let (cuerpo, encontrado) = match l.strip_suffix(b" FOUND") {
            Some(c) => (c, true),
            None => (l, false),
        };
        // La ruta puede llevar ": "; la firma y el "OK", no: se corta por el ÚLTIMO.
        let Some(i) = cuerpo.windows(2).rposition(|w| w == b": ") else { continue };
        let (ruta, resto) = (&cuerpo[..i], &cuerpo[i + 2..]);
        if (encontrado || resto == b"OK") && rutas.contains(ruta) {
            hechos.insert(PathBuf::from(OsString::from_vec(ruta.to_vec())));
        }
    }
    hechos
}

/// ¿El stderr de un rc 2 es la base de firmas (ausente, vacía o corrupta) y no un
/// fichero suelto? `LibClamAV Error: cli_loaddbdir: No supported database files
/// found`, `cl_load()`… Solo en líneas de la librería: los errores de fichero empiezan
/// por la RUTA, y una descarga llamada `database.sql` no debe parecer la base.
pub fn error_de_firmas(stderr: &[u8]) -> bool {
    String::from_utf8_lossy(stderr).lines().any(|l| {
        l.strip_prefix("LibClamAV Error:").is_some_and(|r| {
            let r = r.to_lowercase();
            r.contains("database") || r.contains("load")
        })
    })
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
}

pub fn ajustes_de(v: &serde_json::Value) -> AjustesDl {
    let b = |k: &str, def: bool| v.get(k).and_then(|x| x.as_bool()).unwrap_or(def);
    let gb = v
        .get("dlMaxScanGB")
        .and_then(|x| x.as_f64().or_else(|| x.as_str()?.parse().ok()))
        .filter(|g| *g >= 0.0)
        .unwrap_or(1.0);
    let bytes = (gb * GIB) as u64;
    AjustesDl {
        pausa_ahorro: b("dlPauseInPowerSave", true),
        pausa_bateria: b("dlPauseOnBattery", false),
        // Activada por defecto: `false` explícito la apaga (el `// true` de jq no servía).
        pausa_juego: b("dlPauseWhileGaming", true),
        max_bytes: if bytes < 1 { GIB as u64 } else { bytes },
        reintentos: if b("dlRetryEnabled", true) {
            v.get("dlMaxRetries").and_then(|x| x.as_u64()).map_or(1, |n| n.min(u32::MAX as u64) as u32)
        } else {
            0
        },
        avisar_sin_analizar: b("dlNotifyUnscanned", true),
        enlazar: b("dlLinkDownloads", true),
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

fn porcentaje_bateria() -> u64 {
    baterias_del_sistema()
        .iter()
        .find_map(|p| fs::read_to_string(p.join("capacity")).ok()?.trim().parse().ok())
        .unwrap_or(100)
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

/// ¿Debe pausarse AHORA el escaneo automático? Fail-open. OJO: aquí «jugando» es el
/// `gaming` a secas, sin la gracia de foco de la puerta de los sondeos — y tiene su
/// propio interruptor en la UI.
fn pausado(a: &AjustesDl) -> bool {
    let h = home();
    if a.pausa_juego && hay_juegos_abiertos() {
        return true;
    }
    if (a.pausa_bateria || a.pausa_ahorro) && con_bateria() {
        if a.pausa_bateria {
            return true;
        }
        return porcentaje_bateria() <= umbral_de(&leer_json(&h.join(".config/power-save/config.json")));
    }
    false
}

// ── Estado persistente ────────────────────────────────────────────────────────

struct Escaner {
    salida: Salida,
    /// false con `--simular`: nada de estado en disco.
    persistir: bool,
    dir: PathBuf,
    clam: Vec<String>,
    prioridad_baja: Vec<String>,
    idx: HashMap<PathBuf, Firma>,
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
    lista_file: PathBuf,
    cfg: Config,
}

fn carpeta_descargas(home: &Path) -> Option<PathBuf> {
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

fn segundos_epoch() -> u64 {
    SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn firma(p: &Path) -> Option<Firma> {
    fs::symlink_metadata(p).ok().map(|m| Firma::de(&m))
}

/// `download-hashes`: un XXH64 en hex por línea. Lo ilegible se ignora.
fn leer_hashes(p: &Path) -> HashSet<u64> {
    let mut s: HashSet<u64> = fs::read_to_string(p)
        .unwrap_or_default()
        .lines()
        .filter_map(|l| u64::from_str_radix(l.trim(), 16).ok())
        .collect();
    s.shrink_to_fit();
    s
}

/// Devuelve al sistema lo que el barrido dejó libre: el recorrido materializa todo el
/// árbol (~22 000 rutas aquí) y glibc se queda esas páginas en la arena del hilo.
fn devolver_memoria() {
    #[cfg(all(target_os = "linux", target_env = "gnu"))]
    unsafe {
        libc::malloc_trim(0);
    }
}

/// `find DIR -type f -printf '%T@|%s|%p'`: ficheros regulares, sin seguir enlaces.
/// Devuelve también los directorios, para reponer los watches. ITERATIVO a propósito:
/// con recursión, un árbol absurdamente profundo desbordaría la pila del hilo y
/// (con `panic = "abort"`) se llevaría el proceso entero.
fn recorrer(raiz: &Path, ficheros: &mut Vec<(PathBuf, Firma)>, dirs: &mut Vec<PathBuf>) {
    let mut pila = vec![raiz.to_path_buf()];
    while let Some(dir) = pila.pop() {
        let Ok(rd) = fs::read_dir(&dir) else { continue };
        dirs.push(dir);
        for e in rd.flatten() {
            let Ok(m) = e.metadata() else { continue }; // DirEntry::metadata no sigue enlaces
            if m.is_dir() {
                pila.push(e.path());
            } else if m.is_file() {
                ficheros.push((e.path(), Firma::de(&m)));
            }
        }
    }
}

/// Hashea en un hilo de prioridad mínima (CPU nice 19 + E/S idle). Una ruta sin hash no
/// se pudo leer. `None` = no hubo hilo, así que no se sabe nada de ninguna.
fn hashear_en_segundo_plano(rutas: Vec<PathBuf>) -> Option<HashMap<PathBuf, u64>> {
    let trabajo = move || {
        unsafe {
            let tid = libc::gettid() as libc::id_t;
            libc::setpriority(libc::PRIO_PROCESS, tid, 19);
            // IOPRIO_WHO_PROCESS = 1, IOPRIO_CLASS_IDLE = 3 << 13
            libc::syscall(libc::SYS_ioprio_set, 1, tid, 3 << 13);
        }
        rutas
            .into_iter()
            .filter_map(|r| {
                let h = crate::xxh64::fichero(&r)?;
                Some((r, h))
            })
            .collect()
    };
    // Sin hilo no hay hash: el lote se analiza entero, que es lo seguro.
    std::thread::Builder::new().spawn(trabajo).ok()?.join().ok()
}

fn ruta_bytes(p: &Path) -> &[u8] {
    p.as_os_str().as_bytes()
}

/// Lo que devolvió un `clamscan` sobre el lote.
struct Analisis {
    /// Ficheros que el motor analizó de verdad.
    hechos: HashSet<PathBuf>,
    detecciones: Vec<String>,
    /// Lo no analizado cuenta contra el límite de reintentos de cada fichero. NO cuenta
    /// si el análisis lo cortó una pausa o si falló el motor entero (sin firmas, sin
    /// lanzarse): eso no es culpa del fichero, y agotarle los reintentos lo dejaría
    /// marcado sin analizar por un problema ajeno.
    culpa_del_fichero: bool,
}

impl Analisis {
    fn sin_motor() -> Self {
        Analisis { hechos: HashSet::new(), detecciones: vec![], culpa_del_fichero: false }
    }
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
        // clamscan (standalone) antes que clamdscan (necesita clamd corriendo). Sin los
        // --max-* clamscan SALTA y da por limpio lo > 100 MB.
        let clam: Vec<String> = if en_path("clamscan") {
            ["clamscan", "--no-summary", "--max-filesize=2147483647", "--max-scansize=2147483647"]
                .map(String::from)
                .to_vec()
        } else if en_path("clamdscan") {
            ["clamdscan", "--fdpass", "--no-summary"].map(String::from).to_vec()
        } else {
            vec![]
        };
        // Solo si existen: sin `nice` o `ionice` el spawn fallaría y el
        // lote no se analizaría nunca.
        let mut prioridad_baja = vec![];
        if en_path("nice") {
            prioridad_baja.extend(["nice", "-n", "19"].map(String::from));
        }
        if en_path("ionice") {
            prioridad_baja.extend(["ionice", "-c", "3"].map(String::from));
        }
        // La lista del lote NO va a /tmp con un nombre predecible: otro usuario podría
        // crearla antes y, con `protected_regular`, no se podría escribir nunca — el
        // escáner dejaría de analizar sin decir nada. $XDG_RUNTIME_DIR es 0700 y nuestro.
        let privado = std::env::var_os("XDG_RUNTIME_DIR").map(PathBuf::from).filter(|d| d.is_dir()).unwrap_or(cache.clone());
        let idx_file = cache.join("download-index");
        let hash_file = cache.join("download-hashes");
        let mut idx = HashMap::new();
        let sembrado = idx_file.exists();
        // mtime|tamaño|ruta — la ruta puede llevar '|' (y bytes no UTF-8): todo lo que
        // sigue al 2º '|' es la ruta, tal cual.
        for l in fs::read(&idx_file).unwrap_or_default().split(|&b| b == b'\n') {
            let mut p = l.splitn(3, |&b| b == b'|');
            if let (Some(m), Some(s), Some(f)) = (p.next(), p.next(), p.next()) {
                // Una firma ilegible se descarta: el fichero se vuelve a mirar.
                if let Some(sig) = Firma::leer(m, s).filter(|_| !f.is_empty()) {
                    idx.insert(PathBuf::from(OsString::from_vec(f.to_vec())), sig);
                }
            }
        }
        idx.shrink_to_fit();
        let analizados = leer_hashes(&hash_file);
        let fallos_file = cache.join("download-reintentos.json");
        let fallos = if persistir { fallos_de_json(&leer_json(&fallos_file)) } else { HashMap::new() };
        Escaner {
            salida,
            persistir,
            dir,
            clam,
            prioridad_baja,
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
            lista_file: privado.join(format!("gigishell-eventd-lote.{}", std::process::id())),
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
        let ajustes = ajustes_de(&leer_json(&home().join(".config/gigishell/security.json")));
        // Techo real = min(tope del usuario, lo máximo que clamscan escanea).
        let clam_max = ajustes.max_bytes.min(CLAM_TOPE);
        if pausado(&ajustes) {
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

        // ── Fase A.1: rutas + temporales (y su nombre base) ─────────────────────
        let mut todos = vec![];
        recorrer(&self.dir, &mut todos, &mut dirs);
        let bases_temp: HashSet<PathBuf> =
            todos.iter().filter(|(f, _)| es_temporal(f)).map(|(f, _)| sin_extension(f)).collect();
        // Lo que cuenta como "presente" para podar el índice son los ficheros
        // sin temporal: ni los temporales ni el final cuyo temporal sigue ahí.
        let considerados: Vec<&(PathBuf, Firma)> =
            todos.iter().filter(|(f, _)| !es_temporal(f) && !bases_temp.contains(f)).collect();
        let presentes: HashSet<&PathBuf> = considerados.iter().map(|(f, _)| f).collect();
        let ahora = segundos_epoch() as i64;
        let settle = SETTLE as i64;
        let mut cambiado = false;
        // ¿Hay algo aún escribiéndose? Un temporal con escritura reciente es una descarga en
        // curso; uno quieto (pausada, abortada) no retiene nada.
        let mut en_curso = todos.iter().any(|(f, s)| es_temporal(f) && (0..settle).contains(&s.edad(ahora)));

        // ── Fase A.2: clasificar ───────────────────────────────────────────────
        let mut a_hashear = vec![];
        let mut grandes = vec![];
        let mut ejecutables = vec![];
        for (f, sig) in considerados.iter().map(|e| (&e.0, e.1)) {
            if self.idx.get(f) == Some(&sig) {
                continue; // sin cambios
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
            let lanzable = || self.sembrado && es_lanzable(f);
            if !self.clam.is_empty() && sz > 0 && sz < clam_max {
                a_hashear.push(f.clone());
            } else if !self.clam.is_empty() && sz >= clam_max {
                self.idx.insert(f.clone(), sig);
                cambiado = true;
                if self.sembrado {
                    grandes.push((f.clone(), sz));
                }
                if lanzable() {
                    ejecutables.push(f.clone());
                }
            } else {
                self.idx.insert(f.clone(), sig);
                cambiado = true;
                if lanzable() {
                    ejecutables.push(f.clone());
                }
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

        let firmas: HashMap<&PathBuf, Firma> = considerados.iter().map(|(f, s)| (f, *s)).collect();
        let hashes = if a_hashear.is_empty() { Some(HashMap::new()) } else { hashear_en_segundo_plano(a_hashear.clone()) };
        let mut lote = vec![];
        let mut ilegibles = vec![];
        for f in a_hashear {
            let Some(&sig) = firmas.get(&f) else { continue };
            let hash = hashes.as_ref().map(|h| h.get(&f));
            if hash.flatten().is_some_and(|h| self.analizados.contains(h)) {
                self.idx.insert(f, sig); // contenido ya analizado: marcar y saltar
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
            lote.push(f);
        }

        // Podar lo que ya no existe (o que vuelve a tener su temporal al lado).
        let antes = (self.idx.len(), self.fallos.len());
        self.idx.retain(|f, _| presentes.contains(f));
        self.fallos.retain(|f, _| presentes.contains(f));
        cambiado |= self.idx.len() != antes.0;
        self.fallos_sucios |= self.fallos.len() != antes.1;

        self.avisar_grandes(&grandes);
        self.avisar_ejecutables(&ejecutables);

        let mut agotados = vec![];
        if !ilegibles.is_empty() {
            log(&format!("descargas: {} archivo(s) no se pueden leer; no se lanza el antivirus para ellos", ilegibles.len()));
            let (a, quedan) = self.contar_fallos(&ilegibles, ajustes.reintentos);
            agotados.extend(a);
            if quedan {
                pendiente(RED_SEGURIDAD);
            }
        }

        // ── Fase B: UN clamscan por lote, interrumpible ─────────────────────────
        let lote: Vec<PathBuf> = lote.into_iter().filter(|f| f.is_file()).collect();
        if !lote.is_empty() {
            let Analisis { hechos, detecciones, culpa_del_fichero } = self.analizar(&lote, &ajustes);
            for f in &hechos {
                self.fallos_sucios |= self.fallos.remove(f).is_some();
            }
            let mut agotados_lote = 0;
            if culpa_del_fichero {
                let fallidos: Vec<PathBuf> = lote.iter().filter(|f| !hechos.contains(*f)).cloned().collect();
                let (a, _) = self.contar_fallos(&fallidos, ajustes.reintentos);
                agotados_lote = a.len();
                agotados.extend(a);
            }
            if hechos.len() + agotados_lote < lote.len() {
                // Cortado por una pausa → se retoma tras la calma; motor roto → ritmo lento.
                if pausado(&ajustes) {
                    self.tras_pausa = true;
                    pendiente(REVISION_PAUSA);
                } else {
                    pendiente(RED_SEGURIDAD);
                }
            }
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
                let mut nuevos = String::new();
                for f in lote.iter().filter(|f| hechos.contains(*f)) {
                    let Some(sig) = firma(f) else { continue };
                    self.idx.insert(f.clone(), sig);
                    cambiado = true;
                    if let Some(&h) = hashes.as_ref().and_then(|m| m.get(f)) {
                        if self.analizados.insert(h) {
                            nuevos.push_str(&format!("{h:016x}\n"));
                        }
                    }
                }
                if !nuevos.is_empty() && self.persistir {
                    let _ = fs::OpenOptions::new()
                        .create(true)
                        .append(true)
                        .open(&self.hash_file)
                        .and_then(|mut f| f.write_all(nuevos.as_bytes()));
                }
            }
        }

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
            // El primer intento no es un reintento: falla `reintentos + 1` veces.
            if e.1 > reintentos {
                // Se marca SOLO en el índice (mtime|tamaño), nunca su hash: si el fichero
                // cambia, vuelve a analizarse; y ese contenido no queda sellado como
                // limpio para otra copia.
                self.fallos.remove(f);
                self.idx.insert(f.clone(), sig);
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

    /// Analiza el lote. Ver `Analisis`.
    fn analizar(&mut self, lote: &[PathBuf], ajustes: &AjustesDl) -> Analisis {
        // El hash de arriba puede haber tardado (ficheros grandes): si en ese rato se abrió
        // un juego, ni se lanza. Cargar la base son ~1 GB que el juego necesita.
        if pausado(ajustes) {
            return Analisis::sin_motor();
        }
        // Sin ~1,5 GB libres, cargar la base empujaría a swap o al OOM-killer lo que esté
        // abierto (también un juego que AGS aún no haya detectado). Se aplaza: `barrer` lo
        // ve como lote sin analizar y vuelve en RED_SEGURIDAD; no gasta reintentos.
        if let Some(libre) = ram("MemAvailable").filter(|l| *l < RAM_MINIMA) {
            if !self.avisado_ram {
                self.avisado_ram = true;
                log(&format!("descargas: solo {} MB de RAM disponible; el análisis se aplaza", libre / 1_048_576));
            }
            return Analisis::sin_motor();
        }
        self.avisado_ram = false;
        let mut lista = Vec::new();
        for f in lote {
            lista.extend_from_slice(ruta_bytes(f));
            lista.push(b'\n');
        }
        if let Err(e) = fs::write(&self.lista_file, &lista) {
            log(&format!("descargas: no se pudo escribir la lista del lote: {e}"));
            return Analisis::sin_motor();
        }
        let mut argv: Vec<&str> = self.prioridad_baja.iter().map(String::as_str).collect();
        argv.extend(self.clam.iter().map(String::as_str));
        let mut c = Command::new(argv[0]);
        c.args(&argv[1..]);
        let mut arg_lista = OsString::from("--file-list=");
        arg_lista.push(self.lista_file.as_os_str());
        c.arg(arg_lista);
        let hijo = c.stdout(Stdio::piped()).stderr(Stdio::piped()).stdin(Stdio::null()).spawn();
        let Ok(mut hijo) = hijo else {
            let _ = fs::remove_file(&self.lista_file);
            log("descargas: no se pudo lanzar el antivirus; el lote queda sin marcar");
            return Analisis::sin_motor();
        };
        // Las salidas se leen en otros hilos: un lote con muchas detecciones (o muchos
        // ficheros desaparecidos, en stderr) llenaría la tubería y clamscan se quedaría
        // bloqueado escribiendo.
        fn lector<R: std::io::Read + Send + 'static>(mut r: R) -> std::io::Result<std::thread::JoinHandle<Vec<u8>>> {
            std::thread::Builder::new().spawn(move || {
                let mut s = Vec::new();
                let _ = r.read_to_end(&mut s);
                s
            })
        }
        // Si falta RAM, que el OOM-killer se lleve a clamscan antes que al juego. Bajar la
        // prioridad (subir el valor) está permitido sin privilegios; `nice`/`ionice` hacen
        // `exec`, así que el pid es ya el de clamscan.
        let _ = fs::write(format!("/proc/{}/oom_score_adj", hijo.id()), "1000");
        let lector_out = lector(hijo.stdout.take().unwrap());
        let lector_err = lector(hijo.stderr.take().unwrap());
        let mut cortado = false;
        let estado = loop {
            match hijo.try_wait() {
                Ok(Some(st)) => break Some(st),
                Ok(None) => {
                    if pausado(ajustes) {
                        let _ = hijo.kill();
                        cortado = true;
                        break hijo.wait().ok();
                    }
                    // Cada segundo de más con un juego arrancando es un segundo con ~1 GB
                    // retenido; mirar la pausa son dos lecturas de ficheros diminutos.
                    std::thread::sleep(Duration::from_secs(1));
                }
                Err(_) => break None,
            }
        };
        let leido = |l: std::io::Result<std::thread::JoinHandle<Vec<u8>>>| l.ok().and_then(|h| h.join().ok()).unwrap_or_default();
        let (salida, errores) = (leido(lector_out), leido(lector_err));
        let _ = fs::remove_file(&self.lista_file);
        let rc = estado.and_then(|s| s.code());
        // 0 (limpio) y 1 (encontrado) sin cortar: el motor analizó TODO el lote. Con
        // cualquier otro final (rc 2, muerto por una señal —el OOM se lleva a clamscan:
        // ClamAV 1.x ronda 1 GB—, 126/127, cortado por una pausa) solo cuenta lo que
        // trae su línea de resultado: marcar el resto lo daría por limpio PARA SIEMPRE,
        // porque el memo va por hash de contenido.
        let hechos: HashSet<PathBuf> = if !cortado && matches!(rc, Some(0) | Some(1)) {
            lote.iter().cloned().collect()
        } else {
            analizados_en(&salida, lote)
        };
        let mut culpa_del_fichero = false;
        if !cortado && hechos.len() < lote.len() {
            // rc 2 NO es siempre «sin firmas»: un fichero borrado o movido durante el
            // análisis (~13 s cargando firmas) o ilegible da el mismo código. Solo se
            // avisa si no se analizó nada Y el error es de la base de firmas.
            if rc == Some(2) && hechos.is_empty() && error_de_firmas(&errores) {
                if !self.avisado_motor {
                    self.avisado_motor = true;
                    self.avisar_sin_firmas();
                }
            } else {
                // Muerto por una señal (el OOM-killer, ahora el primero en caer) o no
                // lanzable (126/127): no es culpa del fichero y no gasta sus reintentos.
                culpa_del_fichero = !matches!(rc, None | Some(126) | Some(127));
                // El motivo puede venir por cualquiera de los dos: «No such file» va a
                // stderr, pero «ruta: Access denied» a stdout, con los resultados.
                let (err, out) = (String::from_utf8_lossy(&errores), String::from_utf8_lossy(&salida));
                let motivo = err
                    .lines()
                    .find(|l| !l.trim().is_empty())
                    .or_else(|| out.lines().find(|l| !l.ends_with(": OK") && !l.ends_with(" FOUND")))
                    .unwrap_or("");
                // Sin «se reintentarán»: si se reintenta o se agota lo decide `barrer`.
                log(&format!(
                    "descargas: el antivirus dejó {} de {} sin analizar (código {rc:?}: {})",
                    lote.len() - hechos.len(),
                    lote.len(),
                    recortar(motivo)
                ));
            }
        }
        // Se avisa de lo detectado aunque se cortara: lo ya escaneado cuenta.
        let detecciones = String::from_utf8_lossy(&salida).lines().filter_map(deteccion).collect();
        Analisis { hechos, detecciones, culpa_del_fichero }
    }

    fn avisar_sin_firmas(&self) {
        // El barrido NUNCA actualiza firmas por su cuenta: solo avisa, con botón.
        let script = home().join(".config/hypr/scripts/actualizar-firmas.sh");
        if es_ejecutable(&script) {
            let salida = self.salida;
            let _ = std::thread::Builder::new().spawn(move || {
                if aviso_con_boton(salida, "antivirus.sin-firmas", "critical", "Antivirus sin base de firmas",
                    "ClamAV no puede analizar las descargas. Hasta que se actualicen las firmas NO se dan por analizadas.",
                    60000, "update", "Actualizar firmas", Some(Duration::from_secs(120)))
                {
                    let _ = Command::new(&script).status();
                }
            });
        } else {
            notificar(self.salida, "antivirus.sin-firmas", "critical", "Antivirus sin base de firmas",
                "ClamAV no puede analizar las descargas. Ejecuta 'sudo freshclam'. Hasta entonces NO se dan por analizadas.", 0);
        }
    }

    /// Ficheros que agotaron los reintentos. Mismo patrón que `avisar_grandes`: el botón
    /// lanza `scan-file.sh`, un análisis manual que notifica su propio resultado y NO
    /// toca el estado del escáner (ni índice ni reintentos).
    fn avisar_sin_analizar(&self, agotados: &[PathBuf]) {
        const EVENTO: &str = "descargas.sin-analizar";
        if agotados.is_empty() {
            return;
        }
        if agotados.len() > 4 {
            notificar(self.salida, EVENTO, "normal",
                &format!("{} archivos de Descargas sin analizar", agotados.len()),
                "El antivirus no pudo analizarlos y se agotaron los reintentos. Escanéalos desde Ajustes › Seguridad.", 15000);
            return;
        }
        let scan = home().join(".config/hypr/scripts/scan-file.sh");
        for f in agotados {
            let nombre = nombre_de(f);
            if es_ejecutable(&scan) {
                let (salida, f, scan) = (self.salida, f.clone(), scan.clone());
                let cuerpo = format!("El antivirus no pudo analizar {nombre} y se agotaron los reintentos.");
                let _ = std::thread::Builder::new().spawn(move || {
                    if aviso_con_boton(salida, EVENTO, "normal", "Archivo sin analizar", &cuerpo, 45000,
                        "scan", "Volver a analizar", None)
                    {
                        let _ = Command::new(&scan).arg(&f).status();
                    }
                });
            } else {
                notificar(self.salida, EVENTO, "normal", "Archivo sin analizar",
                    &format!("El antivirus no pudo analizar {nombre} — escanéalo desde Ajustes › Seguridad."), 12000);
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
        let mut s: Vec<u8> = Vec::new();
        for (f, sig) in &self.idx {
            s.extend_from_slice(format!("{}|{}|", sig.mtime, sig.tam).as_bytes());
            s.extend_from_slice(ruta_bytes(f));
            s.push(b'\n');
        }
        let tmp = self.idx_file.with_extension("tmp");
        if fs::write(&tmp, s).is_ok() {
            let _ = fs::rename(&tmp, &self.idx_file);
        }
    }

    /// download-hashes es append-only (~17 B/entrada): pasados 10 MB se quedan las
    /// 100 últimas. Tope duro, no rutina.
    fn valvula_hashes(&mut self) {
        if !self.persistir || fs::metadata(&self.hash_file).map(|m| m.len()).unwrap_or(0) <= 10 * 1024 * 1024 {
            return;
        }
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
    // El más caro del arranque (hash + ClamAV de lo nuevo): nada se descarga en el
    // primer minuto de sesión y `find` lo ve igual después.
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
        assert_eq!(sin_extension(&p("/d/juego.zip.part")), p("/d/juego.zip"));
    }

    #[test]
    fn rutas_no_utf8_sobreviven() {
        // "Instalaci\xf3n.exe" en Latin-1: no es UTF-8 válido.
        let dir = std::env::temp_dir().join(format!("eventd-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let mut nombre = b"Instalaci".to_vec();
        nombre.extend_from_slice(b"\xf3n.exe");
        let f = dir.join(OsString::from_vec(nombre));
        fs::write(&f, b"MZ").unwrap();
        let (mut fs_, mut ds) = (vec![], vec![]);
        recorrer(&dir, &mut fs_, &mut ds);
        assert_eq!(fs_.len(), 1);
        assert!(fs_[0].0.is_file(), "la ruta recorrida tiene que seguir existiendo");
        assert!(es_lanzable(&fs_[0].0));
        assert!(crate::xxh64::fichero(&fs_[0].0).is_some());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn lanzables_por_extension() {
        assert!(extension_lanzable(&p("/d/Setup.EXE")));
        assert!(extension_lanzable(&p("/d/app.AppImage")));
        assert!(!extension_lanzable(&p("/d/foto.png")));
    }

    #[test]
    fn lineas_de_clamscan() {
        assert_eq!(
            deteccion("/home/u/Descargas/eicar.com: Win.Test.EICAR_HDB-1 FOUND").as_deref(),
            Some("/home/u/Descargas/eicar.com: Win.Test.EICAR_HDB-1")
        );
        assert_eq!(deteccion("/home/u/Descargas/a.txt: OK"), None);
    }

    #[test]
    fn analizados_solo_con_linea_completa() {
        let lote = vec![p("/d/a.txt"), p("/d/raro: b.exe"), p("/d/borrado"), p("/d/ilegible"), p("/d/cortado")];
        let mut salida = b"/d/a.txt: OK\n/d/raro: b.exe: Win.Test.EICAR_HDB-1 FOUND\n".to_vec();
        salida.extend_from_slice(b"/d/ilegible: Access denied\n/d/otro-fuera-del-lote: OK\n/d/cortado: O");
        let hechos = analizados_en(&salida, &lote);
        assert_eq!(hechos, HashSet::from([p("/d/a.txt"), p("/d/raro: b.exe")]));
        // Ruta no UTF-8: se compara por bytes.
        let raro = PathBuf::from(OsString::from_vec(b"/d/caf\xe9.zip".to_vec()));
        assert!(analizados_en(b"/d/caf\xe9.zip: OK\n", std::slice::from_ref(&raro)).contains(&raro));
    }

    #[test]
    fn firmas_frente_a_fichero_suelto() {
        assert!(error_de_firmas(b"LibClamAV Error: cli_loaddbdir: No supported database files found in /var/lib/clamav\nERROR: Can't open file or directory\n"));
        assert!(!error_de_firmas(b"/d/x.txt: No such file or directory\nWARNING: /d/x.txt: Can't access file\n"));
        assert!(!error_de_firmas(b"ERROR: Could not connect to clamd on LocalSocket /run/clamav/clamd.ctl\n"));
        assert!(!error_de_firmas(b"/d/database.sql: No such file or directory\nWARNING: /d/database.sql: Can't access file\n"));
    }

    #[test]
    fn ajustes() {
        let v = |s: &str| serde_json::from_str::<serde_json::Value>(s).unwrap();
        let a = ajustes_de(&v("{}"));
        assert_eq!(a, AjustesDl {
            pausa_ahorro: true, pausa_bateria: false, pausa_juego: true, max_bytes: GIB as u64,
            reintentos: 1, avisar_sin_analizar: true, enlazar: true,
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
        assert_eq!(ajustes_de(&v(r#"{"dlMaxScanGB": 0}"#)).max_bytes, GIB as u64);
    }

    #[test]
    fn reintentos_en_json_ida_y_vuelta() {
        let mut fallos = HashMap::new();
        fallos.insert(p("/d/normal: con raro|.zip"), (Firma { mtime: 1_700_000_000, tam: 42 }, 1));
        let latin1 = PathBuf::from(OsString::from_vec(b"/d/Instalaci\xf3n.exe".to_vec()));
        fallos.insert(latin1.clone(), (Firma { mtime: -5, tam: 0 }, 3));
        let texto = fallos_a_json(&fallos).to_string();
        let v: serde_json::Value = serde_json::from_str(&texto).unwrap();
        assert_eq!(fallos_de_json(&v), fallos);
        assert!(texto.contains("rutaHex"), "lo no UTF-8 va en hex");
        // Basura y entradas a medias → se descartan sin romper.
        let v: serde_json::Value = serde_json::from_str(r#"{"archivos":[{"ruta":"/x","mtime":1},{"rutaHex":"zz","mtime":1,"tamano":1,"fallos":1}]}"#).unwrap();
        assert!(fallos_de_json(&v).is_empty());
        assert!(fallos_de_json(&serde_json::Value::Null).is_empty());
        assert_eq!(Firma::leer(b"12", b"34"), Some(Firma { mtime: 12, tam: 34 }));
        assert_eq!(Firma::leer(b"x", b"34"), None);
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
