//! Consulta a VirusTotal, antes que ClamAV: se manda el SHA-256 del fichero, nunca el fichero.
//!
//! - **Solo resuelve lo que tiene un veredicto claro.** Desconocido, dudoso, sin red, sin cupo o
//!   sin clave → sigue a ClamAV, como si esto no existiera.
//! - **Los más grandes primero**: son los que más le cuestan a ClamAV y el cupo gratuito es corto
//!   (4 por minuto, 500 al día). Los pequeños usan los huecos libres; solo los grandes esperan uno.
//! - Con `curl` y no con una biblioteca de TLS dentro del monitor. La clave va por stdin: en los
//!   argumentos se vería en `ps`.

use std::collections::{HashMap, VecDeque};
use std::fs;
use std::io::{Read, Write};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::descargas::extension_lanzable;
use crate::motor::{abrir_zip, zip_cifrado, Amenaza, Analisis, Control, Origen, Zip};
use crate::notif::log;
use crate::sistema::directorio_configuracion;

/// VirusTotal no admite ficheros mayores: no puede conocerlos y calcular su hash sobra.
const TOPE: u64 = 650 * 1024 * 1024;
/// Desde aquí ClamAV puede tardar más que esperar un hueco del cupo.
const GRANDE: u64 = 100 * 1024 * 1024;
const POR_MINUTO: usize = 4;
/// Ejecutables que se consultan de cada ZIP grande.
const MAX_INTERNOS: usize = 4;
const MINUTO: Duration = Duration::from_secs(61);
/// Con menos motores que esto el informe no dice nada (tipo no admitido, tiempo agotado).
const MOTORES_MINIMOS: u64 = 20;
/// Uno o dos motores en rojo suelen ser un falso positivo: decide ClamAV.
const DETECCIONES_MINIMAS: u64 = 3;
/// Lo que se recuerda que no tuvo veredicto, para no repetir la consulta en cada reintento.
const MEMORIA: Duration = Duration::from_secs(3600);

#[derive(Default)]
struct Estado {
    recientes: VecDeque<Instant>,
    /// No preguntar hasta entonces, y con qué clave se decidió: otra nueva lo levanta.
    bloqueo: Option<(Instant, String)>,
    aviso: Option<&'static str>,
    sin_veredicto: HashMap<PathBuf, (Firma, Instant)>,
}

static ESTADO: LazyLock<Mutex<Estado>> = LazyLock::new(Default::default);

fn estado() -> MutexGuard<'static, Estado> {
    ESTADO.lock().unwrap_or_else(|e| e.into_inner())
}

/// Por qué no se está consultando, para Ajustes: `clave`, `cupo` o `red`.
pub fn aviso() -> Option<&'static str> {
    estado().aviso
}

/// La clave que guarda Ajustes. Solo alfanumérica: va dentro de la configuración de `curl`.
fn clave() -> Option<String> {
    let b = fs::read(directorio_configuracion().join("gigishell/virustotal-creds.json")).ok()?;
    let v: Value = serde_json::from_slice(&b).ok()?;
    let k = v.get("api_key")?.as_str()?;
    (!k.is_empty() && k.bytes().all(|c| c.is_ascii_alphanumeric())).then(|| k.to_string())
}

#[derive(Debug, PartialEq)]
enum Respuesta {
    Limpio,
    Amenaza { firma: String, detectan: u64, motores: u64 },
    SinVeredicto,
    /// No se ha podido preguntar: motivo para Ajustes y cuánto dejar de insistir.
    Fallo(&'static str, Duration),
}

fn interpretar(codigo: u16, cuerpo: &[u8]) -> Respuesta {
    match codigo {
        200 => {}
        401 | 403 => return Respuesta::Fallo("clave", Duration::from_secs(3600)),
        429 => return Respuesta::Fallo("cupo", Duration::from_secs(300)),
        // 0: no hubo respuesta.
        0 | 500.. => return Respuesta::Fallo("red", Duration::from_secs(60)),
        _ => return Respuesta::SinVeredicto,
    }
    let v: Value = serde_json::from_slice(cuerpo).unwrap_or(Value::Null);
    let a = &v["data"]["attributes"];
    let stats = &a["last_analysis_stats"];
    let (Some(detectan), Some(sospechan), Some(inofensivos), Some(indetectados)) = (
        stats["malicious"].as_u64(),
        stats["suspicious"].as_u64(),
        stats["harmless"].as_u64(),
        stats["undetected"].as_u64(),
    ) else {
        return Respuesta::SinVeredicto;
    };
    let Some(motores) = detectan.checked_add(sospechan)
        .and_then(|n| n.checked_add(inofensivos))
        .and_then(|n| n.checked_add(indetectados)) else {
        return Respuesta::SinVeredicto;
    };
    if detectan >= DETECCIONES_MINIMAS {
        let firma = a["popular_threat_classification"]["suggested_threat_label"].as_str().unwrap_or("Malware");
        return Respuesta::Amenaza { firma: firma.into(), detectan, motores };
    }
    // Con contraseña los motores no ven el contenido y todos dicen que no detectan nada.
    let cifrado = a["tags"].as_array().is_some_and(|t| t.iter().any(|t| t == "encrypted"));
    if detectan > 0 || sospechan > 0 || motores < MOTORES_MINIMOS || cifrado {
        return Respuesta::SinVeredicto;
    }
    Respuesta::Limpio
}

fn preguntar(clave: &str, sha: &str) -> Respuesta {
    let fallo = Respuesta::Fallo("red", Duration::from_secs(60));
    let hijo = Command::new("curl")
        // -q: sin ~/.curlrc. Primero, o no vale.
        .args(["-q", "-s", "--proto", "=https", "--connect-timeout", "5", "--max-time", "20", "-w", "\n%{http_code}", "-K", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn();
    let Ok(mut hijo) = hijo else { return fallo };
    if let Some(mut entrada) = hijo.stdin.take() {
        let _ = write!(entrada, "header = \"x-apikey: {clave}\"\nurl = \"https://www.virustotal.com/api/v3/files/{sha}\"\n");
    }
    let Ok(o) = hijo.wait_with_output() else { return fallo };
    let Some(corte) = o.stdout.iter().rposition(|b| *b == b'\n') else { return fallo };
    let codigo = std::str::from_utf8(&o.stdout[corte + 1..]).ok().and_then(|s| s.trim().parse().ok()).unwrap_or(0);
    // Una respuesta cortada a medias trae su 200 igual.
    interpretar(if o.status.success() { codigo } else { 0 }, &o.stdout[..corte])
}

/// `None` si no se puede leer o si hay que parar.
fn sha256(mut r: impl Read, parar: &dyn Fn() -> bool) -> Option<String> {
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 256 * 1024];
    let mut revisado = Instant::now();
    loop {
        let n = r.read(&mut buf).ok()?;
        if n == 0 {
            return Some(h.finalize().iter().map(|b| format!("{b:02x}")).collect());
        }
        h.update(&buf[..n]);
        if revisado.elapsed() >= Duration::from_secs(1) {
            revisado = Instant::now();
            if parar() {
                return None;
            }
        }
    }
}

/// Cuánto falta para poder preguntar otra vez. Si es ya, el hueco queda gastado.
fn pedir_hueco(recientes: &mut VecDeque<Instant>, ahora: Instant) -> Option<Duration> {
    while recientes.front().is_some_and(|t| ahora.duration_since(*t) >= MINUTO) {
        recientes.pop_front();
    }
    if recientes.len() < POR_MINUTO {
        recientes.push_back(ahora);
        return None;
    }
    Some(MINUTO - ahora.duration_since(recientes[0]))
}

/// ¿Hay hueco en el cupo? Espera a que lo haya solo si el fichero lo merece.
fn esperar_hueco(ruta: &Path, tam: u64, ctrl: &dyn Control) -> bool {
    loop {
        let Some(falta) = pedir_hueco(&mut estado().recientes, Instant::now()) else { return true };
        if tam < GRANDE || ctrl.corte() || ctrl.cancelado(ruta) {
            return false;
        }
        std::thread::sleep(falta.min(Duration::from_secs(1)));
    }
}

/// Orden de consulta: de mayor a menor, sin lo que VirusTotal no puede conocer.
fn candidatos(lote: &[(PathBuf, u64)]) -> Vec<&(PathBuf, u64)> {
    let mut v: Vec<_> = lote.iter().filter(|(_, tam)| *tam > 0 && *tam <= TOPE).collect();
    v.sort_by_key(|(_, tam)| std::cmp::Reverse(*tam));
    v
}

/// Los ejecutables de un ZIP que merece la pena consultar, por su índice: antes lo que se lanza que
/// las bibliotecas, y de mayor a menor.
fn ejecutables_de(z: &mut Zip) -> Vec<usize> {
    let mut v = vec![];
    for i in 0..z.len() {
        let Ok(e) = z.by_index_raw(i) else { continue };
        let Ok(nombre) = e.name() else { continue };
        let nombre = nombre.to_ascii_lowercase();
        let lanzable = extension_lanzable(Path::new(&nombre)) || nombre.ends_with(".scr");
        if e.is_file() && !e.encrypted() && (1..=TOPE).contains(&e.size()) && (lanzable || nombre.ends_with(".dll")) {
            v.push((!lanzable, std::cmp::Reverse(e.size()), i));
        }
    }
    v.sort();
    v.into_iter().take(MAX_INTERNOS).map(|(_, _, i)| i).collect()
}

/// Pregunta y anota si se pudo. `None`: hay que dejar de preguntar.
fn consulta(clave: &str, sha: &str) -> Option<Respuesta> {
    let r = preguntar(clave, sha);
    let mut e = estado();
    if let Respuesta::Fallo(motivo, espera) = r {
        log(&format!("virustotal: consulta fallida ({motivo}); sigue ClamAV"));
        e.aviso = Some(motivo);
        e.bloqueo = Some((Instant::now() + espera, clave.into()));
        return None;
    }
    e.aviso = None;
    Some(r)
}

type Firma = (i64, u64);

/// La firma del fichero, o `None` si no hay que consultarlo: ya no está, o hace poco que se hizo.
fn por_consultar(ruta: &Path) -> Option<Firma> {
    let firma = fs::metadata(ruta).map(|m| (m.mtime(), m.size())).ok()?;
    let reciente = estado().sin_veredicto.get(ruta).is_some_and(|(f, t)| *f == firma && t.elapsed() < MEMORIA);
    (!reciente).then_some(firma)
}

fn recordar(ruta: &Path, firma: Firma) {
    let mut e = estado();
    e.sin_veredicto.retain(|_, (_, t)| t.elapsed() < MEMORIA);
    e.sin_veredicto.insert(ruta.to_path_buf(), (firma, Instant::now()));
}

/// Lo que VirusTotal resuelve del lote. Lo que falte en `hechos` es para ClamAV.
pub fn consultar(lote: &[(PathBuf, u64)], ctrl: &dyn Control) -> Analisis {
    let mut a = Analisis::default();
    let Some(clave) = clave() else {
        estado().aviso = None;
        return a;
    };
    if estado().bloqueo.as_ref().is_some_and(|(hasta, k)| *k == clave && Instant::now() < *hasta) {
        return a;
    }
    // Los ZIP grandes al final: consultar su interior no ahorra el análisis, el fichero entero sí.
    if consultar_enteros(lote, &clave, ctrl, &mut a) && !a.cortado {
        consultar_internos(lote, &clave, ctrl, &mut a);
    }
    a
}

/// `false` si VirusTotal ha dejado de responder.
fn consultar_enteros(lote: &[(PathBuf, u64)], clave: &str, ctrl: &dyn Control, a: &mut Analisis) -> bool {
    for (ruta, tam) in candidatos(lote) {
        if ctrl.corte() {
            a.cortado = true;
            break;
        }
        if ctrl.cancelado(ruta) {
            continue;
        }
        let Some(firma) = por_consultar(ruta) else { continue };
        if !esperar_hueco(ruta, *tam, ctrl) {
            if *tam < GRANDE {
                break; // los que quedan son aún más pequeños
            }
            continue;
        }
        let parar = || ctrl.corte() || ctrl.cancelado(ruta);
        let Some(sha) = fs::File::open(ruta).ok().and_then(|f| sha256(f, &parar)) else { continue };
        let Some(r) = consulta(clave, &sha) else { return false };
        match r {
            Respuesta::Limpio if !zip_cifrado(ruta, *tam) => {}
            Respuesta::Amenaza { firma, detectan, motores } => a.amenazas.push(Amenaza {
                ruta: ruta.clone(),
                interno: None,
                firma,
                origen: Origen::VirusTotal { detectan, motores, sha256: sha },
            }),
            _ => {
                recordar(ruta, firma);
                continue;
            }
        }
        a.hechos.insert(ruta.clone());
        a.por_virustotal += 1;
        ctrl.termina(ruta, *tam);
    }
    true
}

/// Los ZIP que VirusTotal no admite enteros: pregunta por sus ejecutables. Solo puede condenarlos:
/// que esos estén limpios no dice nada del resto, que sigue siendo de ClamAV.
fn consultar_internos(lote: &[(PathBuf, u64)], clave: &str, ctrl: &dyn Control, a: &mut Analisis) {
    for (ruta, tam) in lote.iter().filter(|(_, tam)| *tam > TOPE) {
        let Some(firma) = por_consultar(ruta) else { continue };
        let Some(mut z) = abrir_zip(ruta, *tam) else { continue };
        let parar = || ctrl.corte() || ctrl.cancelado(ruta);
        for i in ejecutables_de(&mut z) {
            if !esperar_hueco(ruta, *tam, ctrl) {
                break;
            }
            let Ok(e) = z.by_index(i) else { continue };
            let nombre = e.name().map(|n| n.into_owned()).ok();
            // `take`: lo que sale puede no ser lo que el ZIP declara.
            let Some(sha) = sha256(e.take(TOPE), &parar) else { continue };
            let Some(r) = consulta(clave, &sha) else { return };
            if let Respuesta::Amenaza { firma, detectan, motores } = r {
                a.amenazas.push(Amenaza {
                    ruta: ruta.clone(),
                    interno: nombre,
                    firma,
                    origen: Origen::VirusTotal { detectan, motores, sha256: sha },
                });
                a.hechos.insert(ruta.clone());
                a.por_virustotal += 1;
                ctrl.termina(ruta, *tam);
                break;
            }
        }
        if ctrl.corte() {
            a.cortado = true;
            return;
        }
        if !a.hechos.contains(ruta) {
            recordar(ruta, firma);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn informe(mal: u64, sosp: u64, nada: u64, extra: Value) -> Vec<u8> {
        let mut a = json!({ "last_analysis_stats": { "malicious": mal, "suspicious": sosp, "undetected": nada, "harmless": 0, "type-unsupported": 9 } });
        a.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        json!({ "data": { "attributes": a } }).to_string().into_bytes()
    }

    #[test]
    fn veredictos() {
        assert_eq!(interpretar(200, &informe(0, 0, 60, json!({}))), Respuesta::Limpio);
        assert_eq!(
            interpretar(200, &informe(5, 0, 60, json!({ "popular_threat_classification": { "suggested_threat_label": "trojan.x/y" } }))),
            Respuesta::Amenaza { firma: "trojan.x/y".into(), detectan: 5, motores: 65 }
        );
        // Nada de esto puede darse por limpio.
        for dudoso in [informe(1, 0, 60, json!({})), informe(0, 1, 60, json!({})), informe(0, 0, 3, json!({})),
            informe(0, 0, 60, json!({ "tags": ["zip", "encrypted"] })), b"{}".to_vec(), b"<html>".to_vec()] {
            assert_eq!(interpretar(200, &dudoso), Respuesta::SinVeredicto);
        }
        assert_eq!(interpretar(404, b""), Respuesta::SinVeredicto);
        for (codigo, motivo) in [(401, "clave"), (403, "clave"), (429, "cupo"), (0, "red"), (503, "red")] {
            assert!(matches!(interpretar(codigo, b""), Respuesta::Fallo(m, _) if m == motivo));
        }
    }

    #[test]
    fn grandes_primero_y_sin_lo_que_no_cabe() {
        let lote: Vec<(PathBuf, u64)> = [("a", 10), ("b", TOPE + 1), ("c", 500), ("d", 0), ("e", TOPE)].map(|(n, t)| (n.into(), t)).to_vec();
        let orden: Vec<_> = candidatos(&lote).into_iter().map(|(r, _)| r.to_str().unwrap()).collect();
        assert_eq!(orden, ["e", "c", "a"]);
    }

    #[test]
    fn ejecutables_de_un_zip() {
        use zip::write::SimpleFileOptions;
        let mut w = zip::ZipWriter::new(tempfile());
        for (n, t) in [("lib.dll", 900), ("a/peque.EXE", 10), ("foto.jpg", 5000), ("grande.exe", 500), ("otra.dll", 20), ("vacio.exe", 0), ("mini.dll", 1)] {
            w.start_file(n, SimpleFileOptions::default()).unwrap();
            w.write_all(&vec![7; t]).unwrap();
        }
        let mut z = zip::ZipArchive::new(w.finish().unwrap()).unwrap();
        let nombres: Vec<_> = ejecutables_de(&mut z).into_iter().map(|i| z.by_index(i).unwrap().name().unwrap().into_owned()).collect();
        assert_eq!(nombres, ["grande.exe", "a/peque.EXE", "lib.dll", "otra.dll"]);
    }

    fn tempfile() -> fs::File {
        let r = std::env::temp_dir().join(format!("eventd-vt-{}.zip", std::process::id()));
        let f = fs::File::options().read(true).write(true).create(true).truncate(true).open(&r).unwrap();
        let _ = fs::remove_file(&r); // sigue abierto
        f
    }

    #[test]
    fn cupo_por_minuto() {
        let (mut r, t) = (VecDeque::new(), Instant::now());
        for _ in 0..POR_MINUTO {
            assert_eq!(pedir_hueco(&mut r, t), None);
        }
        assert_eq!(pedir_hueco(&mut r, t + Duration::from_secs(1)), Some(Duration::from_secs(60)));
        assert_eq!(pedir_hueco(&mut r, t + MINUTO), None);
    }
}
