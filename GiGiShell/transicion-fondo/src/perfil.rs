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

fn dir_xdg(var: &str, defecto: &str) -> PathBuf {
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
}
