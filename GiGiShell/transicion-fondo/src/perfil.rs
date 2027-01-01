//! Los mapas de la transición «perfil», si el fondo nuevo los tiene. Los prepara `perfil.py` (en
//! segundo plano, tras cada cambio); aquí solo se leen: si no están, toca contagio y no se espera.

use image::RgbImage;
use std::ffi::OsString;
use std::os::unix::ffi::OsStrExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

pub struct MapasPerfil {
    /// R: distancia exterior ancha · G: profundidad dentro del personaje · B: distancia con signo.
    pub campo: Arc<RgbImage>,
    /// R: posición a lo largo del contorno · G/B: orden exterior, 16 bits.
    pub linea: Arc<RgbImage>,
}

/// FNV-1a de 64 bits: la misma que `clave()` de perfil.py.
pub fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325u64, |h, &b| (h ^ b as u64).wrapping_mul(0x0100_0000_01b3))
}

/// «ruta real|tamaño|mtime», como perfil.py: cambiar la imagen cambia la clave.
pub fn clave(ruta: &Path) -> Option<String> {
    let real = std::fs::canonicalize(ruta).ok()?;
    let meta = std::fs::metadata(&real).ok()?;
    let mtime = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_secs();
    let mut texto = real.as_os_str().as_bytes().to_vec();
    texto.extend_from_slice(format!("|{}|{}", meta.len(), mtime).as_bytes());
    Some(format!("{:016x}", fnv1a(&texto)))
}

pub(crate) fn dir_xdg(var: &str, defecto: &str) -> PathBuf {
    std::env::var_os(var)
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(std::env::var_os("HOME").unwrap_or_else(OsString::new)).join(defecto))
}

/// `~/.config/gigishell/fondos-sin-perfil.txt`: una ruta real por línea, `#` comenta. La ruta
/// entera, no el nombre: en dos carpetas puede haber fondos distintos que se llamen igual.
pub fn excluido(lista: &str, ruta: &Path) -> bool {
    let Some(ruta) = ruta.to_str() else { return false };
    lista.lines().map(str::trim).any(|l| !l.is_empty() && !l.starts_with('#') && l == ruta)
}

pub fn buscar(ruta: &Path) -> Option<MapasPerfil> {
    let lista = std::fs::read_to_string(dir_xdg("XDG_CONFIG_HOME", ".config").join("gigishell/fondos-sin-perfil.txt"))
        .unwrap_or_default();
    if excluido(&lista, &std::fs::canonicalize(ruta).ok()?) {
        return None;
    }
    let base = dir_xdg("XDG_CACHE_HOME", ".cache").join("gigishell/transicion-perfil").join(clave(ruta)?);
    let marca = base.with_extension("json");
    let meta: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&marca).ok()?).ok()?;
    if meta.get("ok") != Some(&serde_json::Value::Bool(true)) {
        return None;
    }
    let abrir = |sufijo: &str| -> Option<RgbImage> {
        let mut p = base.clone().into_os_string();
        p.push(sufijo);
        Some(image::open(PathBuf::from(p)).ok()?.into_rgb8())
    };
    let (campo, linea) = (abrir("-campo.png")?, abrir("-linea.png")?);
    if campo.dimensions() != linea.dimensions() || campo.width() == 0 {
        return None;
    }
    // La poda de perfil.py borra primero lo que hace más que no se usa: usarlo renueva la fecha.
    if let Ok(f) = std::fs::File::options().write(true).open(&marca) {
        let _ = f.set_modified(SystemTime::now());
    }
    Some(MapasPerfil { campo: Arc::new(campo), linea: Arc::new(linea) })
}

/// Recorte de awww (cubrir, centrado) en coordenadas del mapa: uv_mapa = xy + uv_pantalla · zw.
pub fn recorte(mapa: (u32, u32), pantalla: (u32, u32)) -> [f32; 4] {
    let am = mapa.0 as f32 / mapa.1.max(1) as f32;
    let ap = pantalla.0 as f32 / pantalla.1.max(1) as f32;
    if am > ap {
        let zw = ap / am;
        [(1.0 - zw) / 2.0, 0.0, zw, 1.0]
    } else {
        let zh = am / ap;
        [0.0, (1.0 - zh) / 2.0, 1.0, zh]
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    #[test]
    fn fnv_conocido() {
        // Vectores de referencia de FNV-1a 64.
        assert_eq!(fnv1a(b""), 0xcbf29ce484222325);
        assert_eq!(fnv1a(b"a"), 0xaf63dc4c8601ec8c);
    }

    /// El contrato con `perfil.py`: si las dos claves dejan de casar no hay ningún error, los
    /// fondos preparados salen con «contagio» para siempre.
    #[test]
    fn la_clave_es_la_misma_que_la_de_perfil_py() {
        let dir = std::env::temp_dir().join(format!("transicion-clave-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let real = dir.join("añil y mar.png");
        std::fs::write(&real, b"datos").unwrap();
        let enlace = dir.join("enlace.png");
        let _ = std::fs::remove_file(&enlace);
        std::os::unix::fs::symlink(&real, &enlace).unwrap();

        let py = std::process::Command::new("python3")
            .args(["-I", "-B", "-c", "import sys; sys.path.insert(0, sys.argv[1]); import perfil; print(perfil.clave(sys.argv[2]))"])
            .arg(env!("CARGO_MANIFEST_DIR"))
            .arg(&enlace)
            .output()
            .expect("python3 hace falta: es quien prepara los mapas");
        let rust = clave(&enlace);
        let _ = std::fs::remove_dir_all(&dir);

        assert!(py.status.success(), "{}", String::from_utf8_lossy(&py.stderr));
        assert_eq!(rust.as_deref(), Some(String::from_utf8_lossy(&py.stdout).trim()));
    }

    #[test]
    fn lista_de_exclusion() {
        let l = "# comentario\n  /w/gojo.png \n\n/w/x/sekiro.jpg\n";
        assert!(excluido(l, Path::new("/w/gojo.png")));
        assert!(excluido(l, Path::new("/w/x/sekiro.jpg")));
        assert!(!excluido(l, Path::new("/w/y/gojo.png")));
        assert!(!excluido(l, Path::new("# comentario")));
    }

    #[test]
    fn recorte_como_awww() {
        // Imagen más ancha que la pantalla: se recortan los lados.
        let r = recorte((2000, 1000), (1600, 1000));
        assert!((r[2] - 0.8).abs() < 1e-6 && (r[0] - 0.1).abs() < 1e-6 && r[3] == 1.0);
        // Más alta: arriba y abajo.
        let r = recorte((1000, 1000), (2000, 1000));
        assert!((r[3] - 0.5).abs() < 1e-6 && (r[1] - 0.25).abs() < 1e-6 && r[2] == 1.0);
    }

    /// No es un test por sí mismo: es `buscar` en un proceso aparte, para darle sus `XDG_*` sin
    /// tocar el entorno de los demás tests.
    #[test]
    #[ignore = "lo lanza lee_los_mapas_que_prepara_perfil_py"]
    fn hijo_buscar() {
        let Some(fondo) = std::env::var_os("GIGI_TEST_FONDO") else { return };
        match buscar(Path::new(&fondo)) {
            Some(m) => println!("MAPAS {:?} {:?}", m.campo.dimensions(), m.linea.dimensions()),
            None => println!("SIN MAPAS"),
        }
    }

    /// `perfil.py` de verdad (con un modelo de mentira) deja la caché y el binario la lee: nombres,
    /// marca, formato de los PNG, exclusión y renovación de la fecha para la poda.
    #[test]
    fn lee_los_mapas_que_prepara_perfil_py() {
        let venv = PathBuf::from(std::env::var_os("HOME").unwrap_or_default()).join(".local/share/gigishell/perfil/venv/bin/python");
        let Some(python) = [venv, PathBuf::from("python3")].into_iter().find(|p| {
            Command::new(p).args(["-B", "-c", "import numpy, cv2, PIL"]).output().is_ok_and(|s| s.status.success())
        }) else {
            return; // sin las dependencias de los mapas
        };
        let dir = std::env::temp_dir().join(format!("gigi-perfil-{}", std::process::id()));
        struct Limpiar(PathBuf);
        impl Drop for Limpiar {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }
        let _limpiar = Limpiar(dir.clone());
        std::fs::create_dir_all(dir.join("datos/gigishell/perfil")).unwrap();
        std::fs::write(dir.join("datos/gigishell/perfil/birefnet-general-lite.onnx"), b"").unwrap();
        let fondo = dir.join("con espacios ñ.png");
        RgbImage::from_fn(640, 360, |x, y| {
            let dentro = (x as i32 - 320).pow(2) + (y as i32 - 180).pow(2) < 90 * 90;
            image::Rgb(if dentro { [20, 10, 10] } else { [230, 230, 240] })
        })
        .save(&fondo)
        .unwrap();

        let entorno = |c: &mut Command| {
            c.env("XDG_CACHE_HOME", dir.join("cache"))
                .env("XDG_CONFIG_HOME", dir.join("config"))
                .env("XDG_DATA_HOME", dir.join("datos"));
        };
        let guion = r#"
import sys, types, numpy as np
class Sesion:
    def __init__(self, *a, **k): pass
    def get_inputs(self): return [types.SimpleNamespace(name="x")]
    def run(self, _, e): return [np.where(e["x"][:, :1] < 0, 12.0, -12.0).astype(np.float32)]
sys.modules["onnxruntime"] = types.SimpleNamespace(SessionOptions=types.SimpleNamespace, InferenceSession=Sesion)
sys.path.insert(0, sys.argv[1])
import perfil
perfil.ram_disponible = lambda: perfil.RAM_NECESARIA
sys.exit(perfil.preparar(sys.argv[2:]))
"#;
        let mut preparar = Command::new(&python);
        preparar.args(["-B", "-c", guion, env!("CARGO_MANIFEST_DIR")]).arg(&fondo);
        entorno(&mut preparar);
        let hecho = preparar.output().unwrap();
        assert!(hecho.status.success(), "{}", String::from_utf8_lossy(&hecho.stderr));

        let leer = || {
            let mut hijo = Command::new(std::env::current_exe().unwrap());
            hijo.args(["--exact", "perfil::tests::hijo_buscar", "--ignored", "--nocapture"]).env("GIGI_TEST_FONDO", &fondo);
            entorno(&mut hijo);
            String::from_utf8_lossy(&hijo.output().unwrap().stdout).into_owned()
        };
        let marca = std::fs::read_dir(dir.join("cache/gigishell/transicion-perfil"))
            .unwrap()
            .flatten()
            .map(|e| e.path())
            .find(|p| p.extension().is_some_and(|e| e == "json"))
            .expect("preparar no dejó la marca");
        let antigua = UNIX_EPOCH + std::time::Duration::from_secs(1000);
        std::fs::File::options().write(true).open(&marca).unwrap().set_modified(antigua).unwrap();

        let salida = leer();
        assert!(salida.contains("MAPAS (640, 360) (640, 360)"), "{salida}");
        assert!(std::fs::metadata(&marca).unwrap().modified().unwrap() > antigua, "usarlo renueva la fecha");

        std::fs::create_dir_all(dir.join("config/gigishell")).unwrap();
        let lista = dir.join("config/gigishell/fondos-sin-perfil.txt");
        std::fs::write(&lista, format!("# comentario\n{}\n", std::fs::canonicalize(&fondo).unwrap().display())).unwrap();
        assert!(leer().contains("SIN MAPAS"), "excluido por el usuario");
        std::fs::remove_file(&lista).unwrap();

        std::fs::write(&fondo, b"otra imagen").unwrap();
        assert!(leer().contains("SIN MAPAS"), "la imagen cambió: la caché ya no es suya");
    }
}
