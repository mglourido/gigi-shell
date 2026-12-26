//! Decodificar y recortar como awww (`--resize crop`, su valor por defecto): escalar hasta CUBRIR
//! la salida y recortar lo que sobra, centrado. Si el recorte no coincidiera con el de awww, el
//! relevo saltaría de encuadre al apartarse la capa.

use crate::fallo::Fallo;
use fast_image_resize::images::{Image, ImageRef};
use fast_image_resize::{FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer};
use image::{DynamicImage, RgbImage};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

pub fn abrir(ruta: &Path) -> Result<DynamicImage, Fallo> {
    image::open(ruta).map_err(|e| Fallo::Error(format!("{}: {e}", ruta.display())))
}

/// Decodifica `ruta` UNA vez y la cubre a cada uno de los tamaños pedidos; la decodificación
/// completa se suelta al volver (solo quedan los búferes ya del tamaño de la salida).
pub fn abrir_a_tamanos(ruta: &Path, tamanos: &[(u32, u32)]) -> Result<HashMap<(u32, u32), Arc<RgbImage>>, Fallo> {
    let img = abrir(ruta)?;
    Ok(tamanos.iter().map(|&(ancho, alto)| ((ancho, alto), Arc::new(cubrir(&img, ancho, alto)))).collect())
}

/// Cubre `ancho`×`alto` recortando al aspecto de la salida (centrado) y escalando en u8 RGB con
/// Lanczos3, el filtro por defecto de awww. Sin intermedio en coma flotante: el de
/// `image::resize_to_fill` ocupaba ~120 MB con una foto de 6300×3600.
pub fn cubrir(img: &DynamicImage, ancho: u32, alto: u32) -> RgbImage {
    let (ancho, alto) = (ancho.max(1), alto.max(1));
    // Una decodificación ya RGB8 se usa tal cual; solo las demás (RGBA, gris…) se copian.
    let convertida;
    let origen: &RgbImage = match img.as_rgb8() {
        Some(rgb) => rgb,
        None => {
            convertida = img.to_rgb8();
            &convertida
        }
    };
    // Los búferes se crean aquí con el tamaño y el tipo que se declaran: no pueden fallar.
    let fuente = ImageRef::new(origen.width(), origen.height(), origen.as_raw(), PixelType::U8x3)
        .expect("búfer RGB8 coherente con sus dimensiones");
    let mut destino = Image::new(ancho, alto, PixelType::U8x3);
    let opciones = ResizeOptions::new()
        .resize_alg(ResizeAlg::Convolution(FilterType::Lanczos3))
        .fit_into_destination(Some((0.5, 0.5)));
    Resizer::new()
        .resize(&fuente, &mut destino, &opciones)
        .expect("mismo tipo de píxel en origen y destino");
    RgbImage::from_raw(ancho, alto, destino.into_vec()).expect("destino de ancho × alto × 3 bytes")
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 8x2: mitad izquierda roja, derecha azul, con una franja verde de 2 px en cada borde.
    fn prueba() -> DynamicImage {
        let mut img = RgbImage::from_pixel(8, 2, image::Rgb([255, 0, 0]));
        for y in 0..2 {
            for x in 4..8 {
                img.put_pixel(x, y, image::Rgb([0, 0, 255]));
            }
            for x in [0, 1, 6, 7] {
                img.put_pixel(x, y, image::Rgb([0, 255, 0]));
            }
        }
        DynamicImage::ImageRgb8(img)
    }

    #[test]
    fn cubre_y_recorta_centrado() {
        let r = cubrir(&prueba(), 4, 2);
        assert_eq!(r.dimensions(), (4, 2));
        // Sobran 4 columnas, 2 por lado: se van las verdes.
        assert!(r.get_pixel(0, 0)[0] > 200 && r.get_pixel(0, 0)[1] < 60);
        assert!(r.get_pixel(3, 1)[2] > 200 && r.get_pixel(3, 1)[1] < 60);
    }

    #[test]
    fn amplia_si_la_imagen_es_pequena() {
        assert_eq!(cubrir(&prueba(), 40, 10).dimensions(), (40, 10));
    }

    #[test]
    fn ruta_inexistente_es_error_1() {
        assert_eq!(abrir(Path::new("/no/existe.png")).unwrap_err().codigo(), 1);
    }

    /// Todos los fondos del repo tienen que abrirse con este decodificador (y sus límites de
    /// memoria): el que no, se cambia siempre con el fundido de reserva.
    #[test]
    fn abre_todos_los_fondos_de_wallpapers() {
        let mut carpetas = vec![Path::new(env!("CARGO_MANIFEST_DIR")).join("../Wallpapers")];
        let mut rutas = Vec::new();
        while let Some(dir) = carpetas.pop() {
            for entrada in std::fs::read_dir(dir).into_iter().flatten().flatten() {
                let ruta = entrada.path();
                let ext = ruta.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
                if ruta.is_dir() {
                    carpetas.push(ruta);
                } else if ["jpg", "jpeg", "png", "webp"].contains(&ext.as_str()) {
                    rutas.push(ruta);
                }
            }
        }
        let hilos = std::thread::available_parallelism().map_or(2, |n| n.get()).min(4);
        let fallos: Vec<String> = std::thread::scope(|s| {
            let tareas: Vec<_> = rutas
                .chunks(rutas.len().div_ceil(hilos).max(1))
                .map(|grupo| s.spawn(move || grupo.iter().filter_map(|r| abrir(r).err().map(|e| e.mensaje().to_string())).collect::<Vec<_>>()))
                .collect();
            tareas.into_iter().flat_map(|t| t.join().unwrap()).collect()
        });
        assert!(fallos.is_empty(), "no se abren:\n{}", fallos.join("\n"));
    }
}
