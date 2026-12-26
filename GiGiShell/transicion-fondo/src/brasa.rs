//! El color con el que arde el borde del contagio: el acento adaptativo del fondo NUEVO.
//!
//! Sale de la caché que mantiene AGS (`~/.cache/gigishell/acento-fondo.json`, ver
//! `ags/servicios/fondos/CLAUDE.md`). No se comprueba el sello: para una brasa basta una paleta
//! algo antigua, y así no hay que replicar aquí cómo se calcula. Si el fondo no está, o no tiene
//! acento, se usa el píxel más cromático de la imagen reducida. Sea cual sea el origen, se
//! LEVANTA: un acento oscuro tiene que encenderse.

use image::RgbImage;
use std::path::Path;

pub fn hex_a_rgb(hex: &str) -> Option<[f32; 3]> {
    let h = hex.strip_prefix('#').unwrap_or(hex);
    if h.len() != 6 || !h.is_ascii() {
        return None;
    }
    let canal = |i: usize| u8::from_str_radix(&h[i..i + 2], 16).ok().map(|v| v as f32 / 255.0);
    Some([canal(0)?, canal(2)?, canal(4)?])
}

/// (tono 0..1, saturación, luminosidad), HSL estándar.
pub fn rgb_a_hsl([r, g, b]: [f32; 3]) -> (f32, f32, f32) {
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let l = (max + min) / 2.0;
    let d = max - min;
    if d < 1e-6 {
        return (0.0, 0.0, l);
    }
    let s = d / (1.0 - (2.0 * l - 1.0).abs());
    let h = if max == r {
        ((g - b) / d).rem_euclid(6.0)
    } else if max == g {
        (b - r) / d + 2.0
    } else {
        (r - g) / d + 4.0
    } / 6.0;
    (h, s.min(1.0), l)
}

pub fn hsl_a_rgb(h: f32, s: f32, l: f32) -> [f32; 3] {
    let c = (1.0 - (2.0 * l - 1.0).abs()) * s;
    let hp = h.rem_euclid(1.0) * 6.0;
    let x = c * (1.0 - (hp % 2.0 - 1.0).abs());
    let (r, g, b) = match hp as u32 {
        0 => (c, x, 0.0),
        1 => (x, c, 0.0),
        2 => (0.0, c, x),
        3 => (0.0, x, c),
        4 => (x, 0.0, c),
        _ => (c, 0.0, x),
    };
    let m = l - c / 2.0;
    [r + m, g + m, b + m]
}

pub fn levantar(rgb: [f32; 3]) -> [f32; 3] {
    let (h, s, l) = rgb_a_hsl(rgb);
    hsl_a_rgb(h, s.max(0.55), l.clamp(0.62, 0.82))
}

/// La línea del perfil: el tono más claro de la paleta en pocket-dots. Aquí solo hay acentos, así
/// que es la brasa aclarada y algo apagada: tiene que leerse tranquila, no encendida.
pub fn tinta(brasa: [f32; 3]) -> [f32; 3] {
    let (h, s, _) = rgb_a_hsl(brasa);
    hsl_a_rgb(h, s.min(0.6), 0.9)
}

pub fn desde_cache(json: &str, ruta: &str) -> Option<[f32; 3]> {
    let valor: serde_json::Value = serde_json::from_str(json).ok()?;
    valor
        .get("entradas")?
        .as_array()?
        .iter()
        .find(|e| e.get("ruta").and_then(|r| r.as_str()) == Some(ruta))?
        .get("acentos")?
        .as_array()?
        .first()?
        .as_str()
        .and_then(hex_a_rgb)
}

/// El píxel de más croma (max − min) de la imagen reducida a 48 px de ancho, que promedia el
/// ruido de un píxel suelto.
pub fn mas_cromatico(img: &RgbImage) -> [f32; 3] {
    let ancho = 48.min(img.width()).max(1);
    let alto = ((img.height() as u64 * ancho as u64) / img.width().max(1) as u64).max(1) as u32;
    let mini = image::imageops::thumbnail(img, ancho, alto);
    let mut mejor = [1.0, 1.0, 1.0];
    let mut croma_mejor = -1.0f32;
    for p in mini.pixels() {
        let c = [p[0] as f32 / 255.0, p[1] as f32 / 255.0, p[2] as f32 / 255.0];
        let croma = c[0].max(c[1]).max(c[2]) - c[0].min(c[1]).min(c[2]);
        if croma > croma_mejor {
            croma_mejor = croma;
            mejor = c;
        }
    }
    mejor
}

pub fn elegir(cache: &Path, nuevo: &Path, imagen: &RgbImage) -> [f32; 3] {
    let desde_acento = std::fs::read_to_string(cache)
        .ok()
        .and_then(|json| desde_cache(&json, &nuevo.to_string_lossy()));
    levantar(desde_acento.unwrap_or_else(|| mas_cromatico(imagen)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cerca(a: [f32; 3], b: [f32; 3]) -> bool {
        a.iter().zip(b).all(|(x, y)| (x - y).abs() < 0.01)
    }

    #[test]
    fn hex() {
        assert!(cerca(hex_a_rgb("#c26a71").unwrap(), [194.0 / 255.0, 106.0 / 255.0, 113.0 / 255.0]));
        assert!(cerca(hex_a_rgb("ff0000").unwrap(), [1.0, 0.0, 0.0]));
        assert_eq!(hex_a_rgb("#12345"), None);
        assert_eq!(hex_a_rgb("#zzzzzz"), None);
    }

    #[test]
    fn levantar_enciende_un_rojo_oscuro() {
        let (h, s, l) = rgb_a_hsl(levantar([0.2, 0.0, 0.0]));
        assert!(h.abs() < 0.01 || (h - 1.0).abs() < 0.01);
        assert!(s >= 0.55 - 1e-3);
        assert!((l - 0.62).abs() < 1e-3);
    }

    #[test]
    fn levantar_baja_un_casi_blanco() {
        let (_, _, l) = rgb_a_hsl(levantar([0.95, 0.9, 0.9]));
        assert!((l - 0.82).abs() < 1e-3);
    }

    #[test]
    fn tinta_clara_y_apagada() {
        let (_, s, l) = rgb_a_hsl(tinta(levantar([0.8, 0.1, 0.1])));
        assert!((l - 0.9).abs() < 1e-3 && s <= 0.6 + 1e-3);
    }

    #[test]
    fn hsl_ida_y_vuelta() {
        let c = [0.3, 0.6, 0.9];
        let (h, s, l) = rgb_a_hsl(c);
        assert!(cerca(hsl_a_rgb(h, s, l), c));
    }

    const CACHE: &str = r##"{"version":1,"entradas":[
        {"ruta":"/w/a.jpg","sello":"x","acentos":["#c26a71","#b88765","#bd6799"]},
        {"ruta":"/w/gris.jpg","sello":"x","acentos":[]},
        {"ruta":"/w/nulo.jpg","sello":"x","acentos":null}]}"##;

    #[test]
    fn cache_entrada_presente() {
        assert!(cerca(desde_cache(CACHE, "/w/a.jpg").unwrap(), hex_a_rgb("#c26a71").unwrap()));
    }

    #[test]
    fn cache_ausente_sin_acento_o_rota() {
        assert_eq!(desde_cache(CACHE, "/w/otro.jpg"), None);
        assert_eq!(desde_cache(CACHE, "/w/gris.jpg"), None);
        assert_eq!(desde_cache(CACHE, "/w/nulo.jpg"), None);
        assert_eq!(desde_cache("{roto", "/w/a.jpg"), None);
    }

    #[test]
    fn mas_cromatico_encuentra_el_rojo() {
        let mut img = RgbImage::from_pixel(64, 40, image::Rgb([120, 120, 120]));
        for y in 0..20 {
            for x in 0..32 {
                img.put_pixel(x, y, image::Rgb([230, 20, 20]));
            }
        }
        let c = mas_cromatico(&img);
        assert!(c[0] > 0.7 && c[1] < 0.3 && c[2] < 0.3, "{c:?}");
    }

    /// El JSON que escribe AGS (`acentoCache.ts`), generado por él mismo: si cambia su forma, la
    /// brasa sale siempre del píxel más vivo sin ningún error.
    #[test]
    fn lee_la_cache_que_escribe_ags() {
        let modulo = concat!(env!("CARGO_MANIFEST_DIR"), "/../ags/servicios/fondos/acentoCache.ts");
        let guion = "const m = await import(process.argv[1]); process.stdout.write(m.serializarEntradas([\
                     {ruta: '/w/con espacios ñ.jpg', sello: 's', acentos: ['#ff0000', '#00ff00', '#0000ff']},\
                     {ruta: '/w/gris.jpg', sello: 's', acentos: null}]))";
        let Ok(salida) = std::process::Command::new("node").args(["--input-type=module", "-e", guion, modulo]).output() else {
            return; // sin node
        };
        assert!(salida.status.success(), "{}", String::from_utf8_lossy(&salida.stderr));
        let json = String::from_utf8(salida.stdout).unwrap();
        assert!(cerca(desde_cache(&json, "/w/con espacios ñ.jpg").unwrap(), [1.0, 0.0, 0.0]), "{json}");
        assert_eq!(desde_cache(&json, "/w/gris.jpg"), None);
    }

    #[test]
    fn elegir_prefiere_el_acento_del_fondo_y_si_no_el_pixel_mas_vivo() {
        let dir = std::env::temp_dir().join(format!("gigi-brasa-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let cache = dir.join("acento-fondo.json");
        std::fs::write(&cache, CACHE).unwrap();
        let azul = RgbImage::from_pixel(64, 36, image::Rgb([0, 0, 220]));
        let de_cache = elegir(&cache, Path::new("/w/a.jpg"), &azul);
        let sin_entrada = elegir(&cache, Path::new("/w/otro.jpg"), &azul);
        let sin_fichero = elegir(&dir.join("no-esta.json"), Path::new("/w/a.jpg"), &azul);
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(de_cache[0] > de_cache[2], "#c26a71 es rojo: {de_cache:?}");
        assert!(sin_entrada[2] > sin_entrada[0], "del azul de la imagen: {sin_entrada:?}");
        assert_eq!(sin_fichero, sin_entrada);
    }
}
