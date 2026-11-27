//! Decodificar y recortar como awww (`--resize crop`, su valor por defecto): escalar hasta CUBRIR
//! la salida y recortar lo que sobra, centrado. Si el recorte no coincidiera con el de awww, el
//! relevo saltaría de encuadre al apartarse la capa.

use crate::fallo::Fallo;
use image::{imageops::FilterType, DynamicImage, RgbImage};
use std::path::Path;

pub fn abrir(ruta: &Path) -> Result<DynamicImage, Fallo> {
    image::open(ruta).map_err(|e| Fallo::Error(format!("{}: {e}", ruta.display())))
}

pub fn cubrir(img: &DynamicImage, ancho: u32, alto: u32) -> RgbImage {
    // resize_to_fill escala para cubrir y recorta centrado: lo mismo que awww.
    img.resize_to_fill(ancho.max(1), alto.max(1), FilterType::Triangle).to_rgb8()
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
}
