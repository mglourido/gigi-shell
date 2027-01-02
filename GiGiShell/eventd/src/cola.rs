//! Lo que el antivirus hace y ha hecho, a la vista de Ajustes: qué analiza, qué se quedó sin
//! analizar y qué amenazas encontró. Y los análisis forzados por el usuario, uno detrás de otro.
//!
//! - **En vivo**, `$XDG_RUNTIME_DIR/gigishell-antivirus.json`: se escribe solo si cambia y como
//!   mucho una vez por segundo. AGS lo sigue con inotify y calcula él el tiempo transcurrido.
//! - **Persistente**, `~/.config/gigishell/antivirus.json`: sin analizar, amenazas, ignorados y
//!   velocidad del equipo. Fuera de la caché: «Borrar caché» no debe borrar el historial. Lo
//!   escribe SOLO este proceso; Ajustes, Orion y rofi lo leen.
//! - **Órdenes** por el socket `$XDG_RUNTIME_DIR/gigishell-antivirus.sock`, una línea JSON por
//!   conexión. El cliente es este mismo binario: `gigishell-eventd --pedir <orden> <dato>`.
//!
//! Un forzado va antes que lo automático: mientras trabaja, `forzado_trabajando()` cuenta como
//! una pausa para el escáner de Descargas.

use std::collections::{HashMap, HashSet, VecDeque};
use std::ffi::{OsStr, OsString};
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Condvar, LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

use crate::clamav::Motivo;
use crate::descargas::{ajustes_actuales, avisar_sin_firmas, carpeta_descargas, clave, fichero_sellos, motivo_pausa, retirar_sello, segundos_epoch};
use crate::motor::{self, Amenaza, Control, Incierto, Origen};
use crate::notif::{hilo, log, notificar, Salida};
use crate::sistema::{directorio_configuracion, home};

/// Entradas que se guardan de cada lista: las más nuevas.
const MAX_HISTORIAL: usize = 500;
/// Filas de automáticos que se publican; el total va aparte.
const MAX_FILAS: usize = 100;
const CALMA_PAUSA: Duration = Duration::from_secs(15);

// ── Rutas en JSON ─────────────────────────────────────────────────────────────

/// Una ruta no UTF-8 va en hex (`rutaHex`): convertida a texto perdería bytes y dejaría de
/// existir. `ruta` va siempre, aunque sea aproximada: es lo que se enseña.
fn con_ruta(mut v: Value, p: &Path) -> Value {
    v["ruta"] = json!(p.to_string_lossy());
    if p.to_str().is_none() {
        v["rutaHex"] = json!(a_hex(p.as_os_str().as_bytes()));
    }
    v
}

fn a_hex(b: &[u8]) -> String {
    b.iter().map(|b| format!("{b:02x}")).collect()
}

fn ruta_de(v: &Value) -> Option<PathBuf> {
    let Some(h) = v.get("rutaHex").and_then(Value::as_str) else {
        return Some(PathBuf::from(v.get("ruta")?.as_str()?));
    };
    let b: Option<Vec<u8>> = (0..h.len()).step_by(2).map(|i| u8::from_str_radix(h.get(i..i + 2)?, 16).ok()).collect();
    Some(PathBuf::from(OsString::from_vec(b?)))
}

// ── Lo persistente ────────────────────────────────────────────────────────────

/// Bytes y segundos de análisis de una extensión, para estimar.
#[derive(Clone, Copy, Default, Debug, PartialEq)]
struct Velocidad {
    bytes: f64,
    segundos: f64,
}

#[derive(Default)]
struct Datos {
    sin_analizar: VecDeque<Value>,
    amenazas: VecDeque<Value>,
    ignorados: Vec<PathBuf>,
    velocidades: HashMap<String, Velocidad>,
    /// Estimación inicial hasta que se mida una carga real.
    carga: f64,
}

const CARGA_INICIAL: f64 = 5.0;

fn extension(p: &Path) -> String {
    p.extension().map(|e| e.to_string_lossy().to_lowercase()).filter(|e| e.len() <= 8).unwrap_or_default()
}

impl Datos {
    fn de_json(v: &Value) -> Option<Datos> {
        let lista = |k: &str| v.get(k).and_then(Value::as_array).cloned().unwrap_or_default();
        v.as_object()?;
        Some(Datos {
            sin_analizar: lista("sinAnalizar").into(),
            amenazas: lista("amenazas").into(),
            ignorados: lista("ignorados").iter().filter_map(ruta_de).collect(),
            velocidades: v.get("velocidades").and_then(Value::as_object).into_iter().flatten()
                .filter_map(|(k, v)| Some((k.clone(), Velocidad { bytes: v.get(0)?.as_f64()?, segundos: v.get(1)?.as_f64()? })))
                .collect(),
            carga: v.get("carga").and_then(Value::as_f64).unwrap_or(CARGA_INICIAL),
        })
    }

    fn a_json(&self) -> Value {
        json!({
            "version": 1,
            "sinAnalizar": self.sin_analizar,
            "amenazas": self.amenazas,
            "ignorados": self.ignorados.iter().map(|p| con_ruta(json!({}), p)).collect::<Vec<_>>(),
            "velocidades": self.velocidades.iter().map(|(k, v)| (k.clone(), json!([v.bytes.round(), v.segundos]))).collect::<serde_json::Map<_, _>>(),
            "carga": self.carga,
        })
    }

    fn medir(&mut self, ruta: &Path, tam: u64, tiempo: Duration, primero: bool) {
        let mut s = tiempo.as_secs_f64();
        if primero {
            if tam < 1_000_000 {
                self.carga = if self.carga == CARGA_INICIAL { s } else { self.carga * 0.7 + s * 0.3 };
                return;
            }
            s = (s - self.carga).max(0.01);
        }
        for k in [extension(ruta), "*".into()] {
            // Con muchas extensiones raras no crece sin fin: esas van solo a la general.
            if self.velocidades.len() >= 64 && !self.velocidades.contains_key(&k) {
                continue;
            }
            let v = self.velocidades.entry(k).or_default();
            v.bytes += tam as f64;
            v.segundos += s;
            // Lo viejo pierde peso: el equipo, las firmas y lo que se descarga cambian.
            if v.segundos > 600.0 {
                v.bytes /= 2.0;
                v.segundos /= 2.0;
            }
        }
    }

    /// Segundos que costará. `None` sin medidas bastantes: mejor nada que inventarlo.
    fn estimar(&self, ruta: &Path, tam: u64) -> Option<f64> {
        [extension(ruta), "*".into()]
            .iter()
            .filter_map(|k| self.velocidades.get(k))
            .find(|v| v.segundos >= 3.0 && v.bytes >= 1e6)
            .map(|v| tam as f64 * v.segundos / v.bytes)
    }
}

// ── Estado compartido ─────────────────────────────────────────────────────────

struct Forzado {
    id: u64,
    ruta: PathBuf,
    carpeta: bool,
    inicio: Option<u64>,
    pausa: Option<&'static str>,
    actual: Option<PathBuf>,
    hechos: usize,
    total: usize,
    bytes: u64,
    bytes_hechos: u64,
    tanda: Option<(usize, usize)>,
    estimado: Option<f64>,
    cancelado: bool,
}

struct Automatico {
    ruta: PathBuf,
    tam: u64,
    inicio: Option<u64>,
    tanda: Option<(usize, usize)>,
    bytes_hechos: u64,
    cancelado: bool,
}

#[derive(Default)]
struct Estado {
    forzados: VecDeque<Forzado>,
    automaticos: VecDeque<Automatico>,
    pausa_auto: Option<&'static str>,
    siguiente_id: u64,
    sucio: bool,
    datos: Datos,
    datos_sucios: bool,
    publicado: Option<Instant>,
}

static ACTIVA: AtomicBool = AtomicBool::new(false);
static ESTADO: LazyLock<Mutex<Estado>> = LazyLock::new(Default::default);
static HAY_FORZADO: Condvar = Condvar::new();

fn estado() -> MutexGuard<'static, Estado> {
    ESTADO.lock().unwrap_or_else(|e| e.into_inner())
}

fn fichero_vivo() -> PathBuf {
    motor::carpeta_privada().join("gigishell-antivirus.json")
}
fn fichero_socket() -> PathBuf {
    motor::carpeta_privada().join("gigishell-antivirus.sock")
}
fn fichero_datos() -> PathBuf {
    directorio_configuracion().join("gigishell/antivirus.json")
}

fn escribir(ruta: &Path, v: &Value) -> bool {
    let tmp = ruta.with_extension("json.tmp");
    fs::write(&tmp, v.to_string()).is_ok()
        && fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600)).is_ok()
        && fs::rename(&tmp, ruta).is_ok()
}

fn id_auto(ruta: &Path) -> String {
    format!("a{:016x}", clave(ruta.as_os_str().as_bytes()))
}

impl Estado {
    fn vivo(&self) -> Value {
        let tanda = |t: Option<(usize, usize)>| t.map(|(n, de)| json!({ "n": n, "de": de }));
        json!({
            "pid": std::process::id(),
            "pausaAutomaticos": self.pausa_auto,
            "forzados": self.forzados.iter().map(|f| con_ruta(json!({
                "id": format!("f{}", f.id), "carpeta": f.carpeta, "inicio": f.inicio, "pausa": f.pausa,
                "actual": f.actual.as_ref().map(|p| p.to_string_lossy()),
                "hechos": f.hechos, "total": f.total, "tam": f.bytes, "bytesHechos": f.bytes_hechos,
                "tanda": tanda(f.tanda), "estimado": f.estimado,
            }), &f.ruta)).collect::<Vec<_>>(),
            "automaticos": self.automaticos.iter().take(MAX_FILAS).map(|a| con_ruta(json!({
                "id": id_auto(&a.ruta), "inicio": a.inicio, "tam": a.tam, "bytesHechos": a.bytes_hechos,
                "tanda": tanda(a.tanda), "estimado": self.datos.estimar(&a.ruta, a.tam),
            }), &a.ruta)).collect::<Vec<_>>(),
            "totalAutomaticos": self.automaticos.len(),
            "virustotal": crate::virustotal::aviso(),
        })
    }

    /// `ya`: sin esperar al segundo de rigor (empieza o acaba algo, o lo pide el usuario).
    fn publicar(&mut self, ya: bool) {
        if !ACTIVA.load(Ordering::Relaxed) {
            return;
        }
        if self.sucio && (ya || self.publicado.is_none_or(|t| t.elapsed() >= Duration::from_secs(1))) {
            self.sucio = !escribir(&fichero_vivo(), &self.vivo());
            self.publicado = Some(Instant::now());
        }
        if self.datos_sucios && ya {
            let f = fichero_datos();
            if let Some(d) = f.parent() {
                let _ = fs::create_dir_all(d);
            }
            self.datos_sucios = !escribir(&f, &self.datos.a_json());
        }
    }

    fn quitar_sin_analizar(&mut self, ruta: &Path) {
        let antes = self.datos.sin_analizar.len();
        self.datos.sin_analizar.retain(|v| ruta_de(v).as_deref() != Some(ruta));
        self.datos_sucios |= self.datos.sin_analizar.len() != antes;
    }
}

// ── Registro de resultados ────────────────────────────────────────────────────

/// Analizado y sin amenazas: deja de estar pendiente, y si antes tuvo una amenaza (el fichero
/// ha cambiado) esta pasa a resuelta.
pub fn registrar_limpio(ruta: &Path) {
    let mut e = estado();
    e.quitar_sin_analizar(ruta);
    let e = &mut *e;
    for a in e.datos.amenazas.iter_mut().filter(|a| a["resuelta"] != json!(true) && ruta_de(a).as_deref() == Some(ruta)) {
        a["resuelta"] = json!(true);
        e.datos_sucios = true;
    }
}

pub fn registrar_sin_analizar(ruta: &Path, i: Incierto, reintentos: u32) {
    let m = fs::symlink_metadata(ruta).ok();
    let tam = m.as_ref().map_or(0, |m| if m.is_dir() { 0 } else { m.size() });
    let mut e = estado();
    e.quitar_sin_analizar(ruta);
    let v = con_ruta(json!({
        "tam": tam, "mtime": m.map(|m| m.mtime()), "fecha": segundos_epoch(), "motivo": i.motivo.clave(),
        "parcial": i.parcial, "reintentos": reintentos, "estimado": e.datos.estimar(ruta, tam),
    }), ruta);
    e.datos.sin_analizar.push_front(v);
    e.datos.sin_analizar.truncate(MAX_HISTORIAL);
    e.datos_sucios = true;
}

/// Carpeta a la que se le achaca la amenaza, para avisar también al lanzar otra cosa de
/// dentro: la analizada. Si es Descargas o `$HOME`, su subcarpeta de primer nivel; un fichero
/// suelto en ellas no marca ninguna, o cualquier descarga saldría como sospechosa.
fn carpeta_marcada(ruta: &Path, analizada: Option<&Path>, amplias: &[PathBuf]) -> Option<PathBuf> {
    let base = analizada?;
    if !amplias.iter().any(|a| a == base) {
        return ruta.starts_with(base).then(|| base.to_path_buf());
    }
    let mut partes = ruta.strip_prefix(base).ok()?.components();
    let primera = partes.next()?;
    partes.next()?;
    Some(base.join(primera))
}

/// Apunta la amenaza. `false` si el usuario ya la ignoró para ese mismo contenido.
pub fn registrar_amenaza(a: &Amenaza, analizada: Option<&Path>, forzado: bool) -> bool {
    let m = fs::metadata(&a.ruta).ok();
    let hash = crate::xxh64::fichero(&a.ruta);
    let contenido = hash.map(|h| format!("{h:016x}"));
    // Un forzado puede hallar lo que antes pasó por limpio (firmas nuevas, VirusTotal).
    if let (true, Some(h)) = (forzado, hash) {
        retirar_sello(&fichero_sellos(), h);
    }
    let amplias: Vec<PathBuf> = [Some(home()), carpeta_descargas(&home())].into_iter().flatten().collect();
    let carpeta = carpeta_marcada(&a.ruta, analizada, &amplias);
    let mut b = a.ruta.as_os_str().as_bytes().to_vec();
    b.push(0);
    b.extend_from_slice(a.interno.as_deref().unwrap_or("").as_bytes());
    let id = format!("{:016x}", clave(&b));
    let (antivirus, detectan, motores, sha256) = match &a.origen {
        Origen::ClamAV => ("clamav", None, None, None),
        Origen::VirusTotal { detectan, motores, sha256 } => ("virustotal", Some(detectan), Some(motores), Some(sha256)),
    };
    let mut e = estado();
    e.quitar_sin_analizar(&a.ruta);
    let previa = e.datos.amenazas.iter().position(|v| v["id"] == json!(id)).and_then(|i| e.datos.amenazas.remove(i));
    let ignorada = contenido.is_some()
        && previa.is_some_and(|p| p["ignorada"] == json!(true) && p["contenido"].as_str() == contenido.as_deref());
    let v = con_ruta(json!({
        "id": id, "interno": a.interno, "firma": a.firma, "tam": m.as_ref().map(|m| m.size()), "mtime": m.map(|m| m.mtime()),
        "fecha": segundos_epoch(), "contenido": contenido, "forzado": forzado, "ignorada": ignorada, "resuelta": false,
        "carpeta": carpeta.map(|c| con_ruta(json!({}), &c)),
        "antivirus": antivirus, "detectan": detectan, "motores": motores, "sha256": sha256,
    }), &a.ruta);
    e.datos.amenazas.push_front(v);
    e.datos.amenazas.truncate(MAX_HISTORIAL);
    e.datos_sucios = true;
    !ignorada
}

pub fn analisis_ignorado(ruta: &Path) -> bool {
    estado().datos.ignorados.iter().any(|p| p == ruta)
}

/// Lo que ya no existe deja de estar «sin analizar». Las amenazas se quedan: son historial.
fn podar() {
    let mut e = estado();
    let antes = e.datos.sin_analizar.len();
    e.datos.sin_analizar.retain(|v| ruta_de(v).is_some_and(|p| fs::symlink_metadata(p).is_ok()));
    e.datos_sucios |= e.datos.sin_analizar.len() != antes;
}

/// Escribe ya lo que haya cambiado.
pub fn guardar() {
    podar();
    estado().publicar(true);
}

// ── Lo automático ─────────────────────────────────────────────────────────────

/// ¿Hay un análisis pedido por el usuario trabajando o a punto? En pausa no cuenta.
pub fn forzado_trabajando() -> bool {
    estado().forzados.front().is_some_and(|f| f.pausa.is_none())
}

pub fn pausa_automaticos(motivo: Option<&'static str>) {
    let mut e = estado();
    if e.pausa_auto != motivo {
        e.pausa_auto = motivo;
        e.sucio = true;
        e.publicar(true);
    }
}

/// `Control` del escáner de Descargas: publica el lote y lo para por pausa o por un forzado.
pub struct ControlAuto<'a> {
    pub pausado: &'a (dyn Fn() -> bool + Sync),
    pub hay_ram: &'a (dyn Fn() -> bool + Sync),
}

impl<'a> ControlAuto<'a> {
    pub fn nuevo(
        lote: &[(PathBuf, u64)],
        pausado: &'a (dyn Fn() -> bool + Sync),
        hay_ram: &'a (dyn Fn() -> bool + Sync),
    ) -> Self {
        let mut e = estado();
        // Lo cancelado mientras estaba en pausa sigue cancelado.
        let cancelados: HashSet<PathBuf> = e.automaticos.iter().filter(|a| a.cancelado).map(|a| a.ruta.clone()).collect();
        e.automaticos = lote.iter()
            .map(|(ruta, tam)| Automatico {
                ruta: ruta.clone(), tam: *tam, inicio: None, tanda: None, bytes_hechos: 0, cancelado: cancelados.contains(ruta),
            })
            .collect();
        e.sucio = true;
        e.publicar(true);
        ControlAuto { pausado, hay_ram }
    }
}

/// Acabó el lote. Si lo cortó una pausa, lo que falta se queda a la vista, en cola.
pub fn fin_automaticos(quedan: bool) {
    let mut e = estado();
    if quedan {
        e.automaticos.iter_mut().for_each(|a| a.inicio = None);
    } else if e.automaticos.is_empty() {
        return;
    } else {
        e.automaticos = VecDeque::new();
    }
    e.sucio = true;
    e.publicar(true);
}

impl Control for ControlAuto<'_> {
    fn corte(&self) -> bool {
        estado().publicar(false);
        (self.pausado)() || forzado_trabajando()
    }
    fn cancelado(&self, ruta: &Path) -> bool {
        estado().automaticos.iter().any(|a| a.cancelado && a.ruta == ruta)
    }
    fn tope(&self) -> Option<Duration> {
        Some(Duration::from_secs(300))
    }
    fn hay_ram(&self) -> bool {
        (self.hay_ram)()
    }
    fn empieza(&self, ruta: &Path) {
        let mut e = estado();
        if let Some(a) = e.automaticos.iter_mut().find(|a| a.ruta == ruta) {
            a.inicio = Some(segundos_epoch());
        }
        e.sucio = true;
    }
    fn termina(&self, ruta: &Path, _tam: u64) {
        let mut e = estado();
        // Suele ser el primero: van en orden.
        if let Some(i) = e.automaticos.iter().position(|a| a.ruta == ruta) {
            e.automaticos.remove(i);
        }
        e.sucio = true;
    }
    fn tanda(&self, ruta: &Path, n: usize, total: usize, hechos: u64) {
        let mut e = estado();
        if let Some(a) = e.automaticos.iter_mut().find(|a| a.ruta == ruta) {
            (a.tanda, a.bytes_hechos) = (Some((n, total)), hechos);
        }
        e.sucio = true;
    }
    fn medida(&self, ruta: &Path, tam: u64, tiempo: Duration, primero: bool) {
        medir(ruta, tam, tiempo, primero);
    }
}

fn medir(ruta: &Path, tam: u64, tiempo: Duration, primero: bool) {
    let mut e = estado();
    e.datos.medir(ruta, tam, tiempo, primero);
    e.datos_sucios = true;
}

// ── Los forzados ──────────────────────────────────────────────────────────────

struct ControlForzado {
    id: u64,
    terminados: Mutex<HashSet<PathBuf>>,
}

impl ControlForzado {
    fn con<T>(&self, f: impl FnOnce(&mut Forzado) -> T) -> Option<T> {
        let mut e = estado();
        let r = e.forzados.iter_mut().find(|x| x.id == self.id).map(f);
        e.sucio = true;
        r
    }
}

fn pausa_de_forzados() -> Option<&'static str> {
    let a = ajustes_actuales();
    if a.ahorro_forzados { motivo_pausa(&a) } else { None }
}

impl Control for ControlForzado {
    fn corte(&self) -> bool {
        estado().publicar(false);
        self.cancelado(Path::new("")) || pausa_de_forzados().is_some()
    }
    fn cancelado(&self, _ruta: &Path) -> bool {
        estado().forzados.iter().any(|f| f.id == self.id && f.cancelado)
    }
    fn tope(&self) -> Option<Duration> {
        None
    }
    fn empieza(&self, ruta: &Path) {
        self.con(|f| (f.actual, f.tanda) = (Some(ruta.to_path_buf()), None));
    }
    fn termina(&self, ruta: &Path, tam: u64) {
        // Tras una pausa el mismo fichero puede volver a empezar: se cuenta una vez.
        if self.terminados.lock().unwrap().insert(ruta.to_path_buf()) {
            self.con(|f| {
                f.hechos += 1;
                f.bytes_hechos += tam;
            });
        }
    }
    fn tanda(&self, _ruta: &Path, n: usize, total: usize, _hechos: u64) {
        self.con(|f| f.tanda = Some((n, total)));
    }
    fn medida(&self, ruta: &Path, tam: u64, tiempo: Duration, primero: bool) {
        medir(ruta, tam, tiempo, primero);
    }
}

/// Ficheros de una ruta, en orden: así Ajustes sabe que los anteriores al actual ya están.
/// No sigue enlaces, como `clamscan -r`. El segundo vector es lo que no se pudo abrir (una
/// carpeta sin permiso): no está revisado, y callarlo daría «sin amenazas» sin haber mirado.
fn ficheros_de(raiz: &Path) -> (Vec<(PathBuf, u64)>, Vec<PathBuf>) {
    let (mut v, mut ilegibles) = (vec![], vec![]);
    let mut pila = vec![raiz.to_path_buf()];
    while let Some(p) = pila.pop() {
        let visto = fs::symlink_metadata(&p).and_then(|m| {
            if m.is_dir() {
                for e in fs::read_dir(&p)? {
                    pila.push(e?.path());
                }
            } else if m.is_file() {
                v.push((p.clone(), m.size()));
            }
            Ok(())
        });
        // Lo borrado o movido entre medias ya no hay que revisarlo.
        if visto.is_err_and(|e| e.kind() != std::io::ErrorKind::NotFound) {
            ilegibles.push(p);
        }
    }
    v.sort();
    (v, ilegibles)
}

fn correr_forzados(salida: Salida) {
    loop {
        let (id, ruta) = {
            let mut e = estado();
            loop {
                if let Some(f) = e.forzados.front() {
                    break (f.id, f.ruta.clone());
                }
                e = HAY_FORZADO.wait(e).unwrap_or_else(|x| x.into_inner());
            }
        };
        forzar(salida, id, &ruta);
        let mut e = estado();
        e.forzados.retain(|f| f.id != id);
        e.sucio = true;
        drop(e);
        guardar();
    }
}

fn forzar(salida: Salida, id: u64, ruta: &Path) {
    let nombre = ruta.file_name().unwrap_or(ruta.as_os_str()).to_string_lossy().into_owned();
    let ctrl = ControlForzado { id, terminados: Default::default() };
    let es_carpeta = ruta.is_dir();
    let (mut resto, ilegibles) = ficheros_de(ruta);
    {
        let mut e = estado();
        let suma = |d: &Datos| resto.iter().map(|(f, t)| d.estimar(f, *t)).sum::<Option<f64>>();
        let estimado = suma(&e.datos);
        if let Some(f) = e.forzados.iter_mut().find(|f| f.id == id) {
            f.inicio = Some(segundos_epoch());
            f.total = resto.len();
            f.bytes = resto.iter().map(|(_, t)| t).sum();
            f.estimado = estimado;
        }
        e.sucio = true;
        e.publicar(true);
    }
    notificar(salida, "analisis.analizando", "low", "Analizando…", &format!("{nombre} — puede tardar en archivos grandes."), 6000);

    let (mut amenazas, mut ignoradas, mut inciertos, mut fallidos) = (vec![], 0, vec![], ilegibles);
    let (mut por_vt, mut por_clamav) = (0, 0);
    let mut en_pausa = false;
    while !resto.is_empty() && !ctrl.cancelado(ruta) {
        if !esperar_pausa(&ctrl, &mut en_pausa) {
            continue;
        }
        let a = motor::analizar(&resto, ajustes_actuales().tandas, &ctrl);
        por_vt += a.por_virustotal;
        por_clamav += a.hechos.len() - a.por_virustotal;
        for x in a.amenazas {
            if registrar_amenaza(&x, es_carpeta.then_some(ruta), true) { amenazas.push(x) } else { ignoradas += 1 }
        }
        for (f, i) in &a.inciertos {
            if i.motivo != Motivo::Cancelado {
                registrar_sin_analizar(f, *i, 0);
                inciertos.push(*i);
            }
        }
        let con_amenaza: HashSet<&PathBuf> = amenazas.iter().map(|x: &Amenaza| &x.ruta).collect();
        for f in a.hechos.iter().filter(|f| !con_amenaza.contains(f)) {
            registrar_limpio(f);
        }
        resto.retain(|(f, _)| !a.hechos.contains(f) && !a.inciertos.contains_key(f) && !a.fallidos.contains(f));
        fallidos.extend(a.fallidos);
        if a.sin_firmas {
            avisar_sin_firmas(salida, "analisis.sin-firmas", "normal", "Análisis ClamAV",
                &format!("No se pudo analizar {nombre}: faltan las firmas."));
            registrar_sin_analizar(ruta, Motivo::Error.into(), 0);
            return;
        }
        // Aunque la pausa ya se haya levantado: también entonces toca la calma.
        en_pausa |= a.cortado;
        if !a.cortado {
            fallidos.extend(resto.drain(..).map(|(f, _)| f)); // murió el motor: no se insiste
        }
        guardar();
    }
    for f in &fallidos {
        registrar_sin_analizar(f, Motivo::Error.into(), 0);
    }
    if ctrl.cancelado(ruta) {
        registrar_sin_analizar(ruta, Motivo::Cancelado.into(), 0);
    }
    if let Some(primera) = amenazas.first() {
        let donde = primera.interno.clone()
            .or_else(|| primera.ruta.strip_prefix(ruta).ok().filter(|p| !p.as_os_str().is_empty()).map(|p| p.to_string_lossy().into_owned()))
            .map(|d| format!(" ({d})")).unwrap_or_default();
        notificar(salida, "analisis.malware", "critical", &format!("Malware detectado ({})", amenazas.len()),
            &format!("{nombre} → {}{donde} — NO lo ejecutes. Detectado por {}.", primera.firma, primera.origen), 0);
    } else if ctrl.cancelado(ruta) {
        // Lo ha parado el usuario: ya lo sabe.
    } else if !inciertos.is_empty() || !fallidos.is_empty() {
        notificar(salida, "analisis.sin-analizar", "normal", "Sin analizar del todo",
            &format!("{nombre}: {}", explicar(es_carpeta, &inciertos, fallidos.len())), 0);
    } else if ignoradas > 0 {
        notificar(salida, "analisis.limpio", "normal", "Sin amenazas nuevas",
            &format!("{nombre}: solo se detectó lo que ya habías ignorado ({ignoradas})."), 8000);
    } else {
        notificar(salida, "analisis.limpio", "normal", "Sin amenazas", &format!("{nombre}: {} amenazas.", match (por_vt, por_clamav) {
            (0, _) => "ClamAV no detectó",
            (_, 0) => "VirusTotal no detectó",
            _ => "VirusTotal y ClamAV no detectaron",
        }), 8000);
    }
}

/// `true` si se puede trabajar. Al levantarse la pausa espera a que lleve un rato así, para no
/// cargar las firmas entre dos partidas; si lo que cambia es el ajuste, sigue sin esperar.
fn esperar_pausa(ctrl: &ControlForzado, en_pausa: &mut bool) -> bool {
    let motivo = pausa_de_forzados();
    if motivo.is_some() {
        *en_pausa = true;
        if ctrl.con(|f| std::mem::replace(&mut f.pausa, motivo)) != Some(motivo) {
            estado().publicar(true);
        }
        std::thread::sleep(Duration::from_secs(2));
        return false;
    }
    if *en_pausa {
        let t0 = Instant::now();
        while t0.elapsed() < CALMA_PAUSA && ajustes_actuales().ahorro_forzados && !ctrl.cancelado(Path::new("")) {
            std::thread::sleep(Duration::from_secs(1));
            if pausa_de_forzados().is_some() {
                return false;
            }
        }
        *en_pausa = false;
        ctrl.con(|f| f.pausa = None);
        estado().publicar(true);
    }
    true
}

fn explicar(carpeta: bool, inciertos: &[Incierto], fallidos: usize) -> String {
    if carpeta {
        return format!("{} archivo(s) sin revisar enteros. En el resto no se detectaron amenazas.", inciertos.len() + fallidos);
    }
    let Some(i) = inciertos.first() else { return "ClamAV no pudo leerlo.".into() };
    if let Some(n) = i.parcial {
        return format!("Analizado en parte: {n} archivo(s) de dentro no se pudieron revisar. En el resto no se detectaron amenazas.");
    }
    explicar_motivo(i.motivo).into()
}

/// La explicación de cada motivo, para los avisos.
pub fn explicar_motivo(m: Motivo) -> &'static str {
    match m {
        Motivo::Cifrado => "Tiene contraseña y ClamAV no puede abrirlo. Revisa su contenido al extraerlo.",
        Motivo::Limite => "Supera los límites de ClamAV y no se ha revisado entero. No lo des por limpio.",
        Motivo::Tiempo => "Tardaba demasiado y no se ha revisado entero. No lo des por limpio.",
        Motivo::Disco => "No hay espacio libre para descomprimirlo por partes.",
        Motivo::Peso => "Supera el tope de auto-análisis.",
        Motivo::Error => "El antivirus no pudo analizarlo.",
        Motivo::Cancelado => "Análisis cancelado.",
    }
}

// ── Órdenes ───────────────────────────────────────────────────────────────────

fn atender(orden: &str, v: &Value) -> Result<(), String> {
    let ruta = || ruta_de(v).ok_or("falta la ruta");
    let id = || v.get("ruta").and_then(Value::as_str).ok_or("falta el identificador");
    match orden {
        "analizar" => {
            let ruta = fs::canonicalize(ruta()?).map_err(|e| e.to_string())?;
            let mut e = estado();
            if !e.forzados.iter().any(|f| f.ruta == ruta && !f.cancelado) {
                e.siguiente_id += 1;
                let id = e.siguiente_id;
                e.forzados.push_back(Forzado {
                    id, carpeta: ruta.is_dir(), ruta, inicio: None, pausa: None, actual: None, hechos: 0, total: 0,
                    bytes: 0, bytes_hechos: 0, tanda: None, estimado: None, cancelado: false,
                });
            }
            HAY_FORZADO.notify_one();
        }
        "cancelar" => {
            let id = id()?;
            let mut e = estado();
            let e = &mut *e;
            let forzado = e.forzados.iter().position(|f| format!("f{}", f.id) == id);
            if let Some(i) = forzado {
                e.forzados[i].cancelado = true;
                // El que aún no ha empezado se va ya; el que trabaja lo retira su hilo.
                if i > 0 {
                    e.forzados.remove(i);
                }
            } else {
                e.automaticos.iter_mut().find(|a| id_auto(&a.ruta) == id).ok_or("ya ha terminado")?.cancelado = true;
            }
        }
        "ignorar-analisis" => {
            let ruta = ruta()?;
            let mut e = estado();
            e.quitar_sin_analizar(&ruta);
            if !e.datos.ignorados.contains(&ruta) {
                e.datos.ignorados.push(ruta);
            }
            e.datos_sucios = true;
        }
        "atender-analisis" => {
            let ruta = ruta()?;
            let mut e = estado();
            e.datos.ignorados.retain(|p| *p != ruta);
            e.datos_sucios = true;
        }
        "ignorar-amenaza" | "atender-amenaza" => {
            let id = id()?;
            let mut e = estado();
            let a = e.datos.amenazas.iter_mut().find(|a| a["id"] == json!(id)).ok_or("no existe")?;
            a["ignorada"] = json!(orden == "ignorar-amenaza");
            e.datos_sucios = true;
        }
        _ => return Err(format!("orden desconocida: {orden}")),
    }
    let mut e = estado();
    e.sucio = true;
    e.publicar(true);
    Ok(())
}

fn servir(c: UnixStream) {
    let _ = c.set_read_timeout(Some(Duration::from_secs(2)));
    let mut linea = String::new();
    let leida = BufReader::new((&c).take(64 * 1024)).read_line(&mut linea);
    let r = match (leida, serde_json::from_str::<Value>(&linea)) {
        (Ok(_), Ok(v)) => atender(v.get("orden").and_then(Value::as_str).unwrap_or(""), &v),
        _ => Err("petición ilegible".into()),
    };
    let _ = writeln!(&c, "{}", match r {
        Ok(()) => json!({ "ok": true }),
        Err(e) => json!({ "ok": false, "error": e }),
    });
}

/// `--pedir <orden> <ruta o id>`. Sale con 0 si se aceptó, 1 si se rechazó y 3 si no hay
/// monitor que atienda (los scripts analizan entonces por su cuenta).
pub fn pedir(orden: &OsStr, dato: &OsStr) -> i32 {
    let Ok(mut c) = UnixStream::connect(fichero_socket()) else { return 3 };
    let _ = c.set_read_timeout(Some(Duration::from_secs(5)));
    let v = con_ruta(json!({ "orden": orden.to_string_lossy() }), Path::new(dato));
    let mut r = String::new();
    if writeln!(c, "{v}").is_err() || BufReader::new(&c).read_line(&mut r).is_err() {
        return 3;
    }
    let r: Value = serde_json::from_str(&r).unwrap_or(Value::Null);
    if r["ok"] == json!(true) {
        return 0;
    }
    let _ = writeln!(std::io::stderr(), "{}", r["error"].as_str().unwrap_or("sin respuesta"));
    if r.is_null() { 3 } else { 1 }
}

/// Carga el historial y abre el socket. Solo el proceso real: con `--simular` no se escribe
/// nada ni se le quita el socket al monitor en marcha.
pub fn iniciar(salida: Salida) {
    if salida != Salida::Real {
        return;
    }
    let f = fichero_datos();
    let datos = match fs::read(&f) {
        Err(_) => Datos { carga: CARGA_INICIAL, ..Default::default() },
        Ok(b) => serde_json::from_slice(&b).ok().as_ref().and_then(Datos::de_json).unwrap_or_else(|| {
            // El historial no se puede regenerar: se aparta en vez de pisarlo.
            let _ = fs::rename(&f, f.with_extension("json.ilegible"));
            log("antivirus: antivirus.json no se entiende; se aparta y se empieza de nuevo");
            Datos { carga: CARGA_INICIAL, ..Default::default() }
        }),
    };
    ACTIVA.store(true, Ordering::Relaxed);
    motor::limpiar_restos();
    {
        let mut e = estado();
        e.datos = datos;
        e.sucio = true;
    }
    guardar();
    hilo("forzados", move || correr_forzados(salida));
    let s = fichero_socket();
    let _ = fs::remove_file(&s); // el de una instancia anterior: el cerrojo ya la retiró
    match UnixListener::bind(&s) {
        Ok(l) => hilo("ordenes", move || l.incoming().flatten().for_each(servir)),
        Err(e) => log(&format!("antivirus: sin socket de órdenes: {e}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(s: &str) -> PathBuf {
        PathBuf::from(s)
    }

    #[test]
    fn carpeta_que_se_marca() {
        let amplias = [p("/home/u"), p("/home/u/Descargas")];
        let m = |r: &str, a: Option<&str>| carpeta_marcada(&p(r), a.map(p).as_deref(), &amplias);
        assert_eq!(m("/x/juego/bin/a.exe", Some("/x/juego")), Some(p("/x/juego")));
        assert_eq!(m("/home/u/Descargas/juego/bin/a.exe", Some("/home/u/Descargas")), Some(p("/home/u/Descargas/juego")));
        assert_eq!(m("/home/u/Descargas/a.exe", Some("/home/u/Descargas")), None);
        assert_eq!(m("/x/a.exe", None), None);
    }

    #[test]
    fn lo_que_no_se_puede_abrir_no_pasa_por_limpio() {
        use std::os::unix::fs::PermissionsExt;
        let d = std::env::temp_dir().join(format!("eventd-cola-ficheros-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(d.join("cerrada")).unwrap();
        fs::write(d.join("b.txt"), "bb").unwrap();
        fs::write(d.join("cerrada/virus.exe"), "x").unwrap();
        std::os::unix::fs::symlink("/", d.join("enlace")).unwrap();
        let modo = |m| fs::set_permissions(d.join("cerrada"), fs::Permissions::from_mode(m)).unwrap();
        modo(0o000);
        let como_root = fs::read_dir(d.join("cerrada")).is_ok();
        let (ficheros, ilegibles) = ficheros_de(&d);
        modo(0o700);
        if !como_root {
            assert_eq!(ficheros, vec![(d.join("b.txt"), 2)], "el enlace no se sigue");
            assert_eq!(ilegibles, vec![d.join("cerrada")]);
        }
        // Algo que desaparece a mitad no es un fallo.
        assert!(ficheros_de(&d.join("no-existe")).1.is_empty());
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn estimacion() {
        let mut d = Datos { carga: CARGA_INICIAL, ..Default::default() };
        assert_eq!(d.estimar(&p("/a.zip"), 100), None, "sin medidas no se inventa");
        d.medir(&p("/x.txt"), 10, Duration::from_secs(6), true);
        assert_eq!(d.carga, 6.0);
        d.medir(&p("/a.ZIP"), 50_000_000, Duration::from_secs(16), true); // 10 s sin la carga
        assert_eq!(d.estimar(&p("/b.zip"), 100_000_000), Some(20.0));
        assert_eq!(d.estimar(&p("/b.iso"), 100_000_000), Some(20.0), "sin medidas suyas, la general");
    }

    #[test]
    fn datos_ida_y_vuelta() {
        let raro = PathBuf::from(OsString::from_vec(b"/d/caf\xe9.zip".to_vec()));
        let mut d = Datos { ignorados: vec![raro.clone(), p("/d/b")], carga: 5.5, ..Default::default() };
        d.sin_analizar.push_front(con_ruta(json!({ "motivo": "tiempo" }), &raro));
        d.velocidades.insert("zip".into(), Velocidad { bytes: 100.0, segundos: 2.5 });
        let v: Value = serde_json::from_str(&d.a_json().to_string()).unwrap();
        let d2 = Datos::de_json(&v).unwrap();
        assert_eq!(d2.ignorados, d.ignorados);
        assert_eq!(ruta_de(&d2.sin_analizar[0]), Some(raro));
        assert_eq!((d2.velocidades["zip"], d2.carga), (d.velocidades["zip"], 5.5));
        assert!(Datos::de_json(&json!([])).is_none());
    }
}
