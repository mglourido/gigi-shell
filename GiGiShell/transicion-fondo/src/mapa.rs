//! El mapa de contagio: CUÁNDO llega el fondo nuevo a cada celda. Port de `contagion_map()` de
//! `wallfx` (pocket-dots), sin pool ni caché: en Rust cuesta ~10–20 ms y se hace en cada cambio.
//!
//! Colonias que caen en sitios y momentos al azar y se comen el fondo viejo a lo largo de un
//! campo de ruido, con grano por celda: eso da los frentes irregulares y con zarcillos. Los
//! tiempos se ORDENAN por área, así que al 30 % de la animación el 30 % de la pantalla es nuevo.

use std::cmp::Reverse;
use std::collections::BinaryHeap;

/// Lado de una celda en píxeles físicos. Las escalas del ruido están afinadas para esta rejilla
/// (480 de ancho en 1920): cambiar esto cambia el aspecto.
pub const CELDA_PX: f64 = 4.0;

pub struct Mapa {
    pub ancho: usize,
    pub alto: usize,
    /// Llegada ordenada por área, 0..1, fila 0 arriba.
    pub llegada: Vec<f32>,
    /// La misma llegada suavizada (gaussiano σ 2,5 celdas): el brillo que acompaña al frente.
    pub liso: Vec<f32>,
}

pub fn dimensiones(ancho_px: u32, alto_px: u32) -> (usize, usize) {
    let celdas = |px: u32| ((px as f64 / CELDA_PX).round() as usize).max(1);
    (celdas(ancho_px), celdas(alto_px))
}

fn suave(f: f64) -> f64 {
    f * f * (3.0 - 2.0 * f)
}

fn uniforme(rng: &mut fastrand::Rng, a: f64, b: f64) -> f64 {
    a + (b - a) * rng.f64()
}

/// Ruido de valor: una red aleatoria interpolada con smoothstep.
fn ruido_valor(rng: &mut fastrand::Rng, w: usize, h: usize, escala: f64) -> Vec<f64> {
    let nx = (w as f64 / escala) as usize + 3;
    let ny = (h as f64 / escala) as usize + 3;
    let red: Vec<f64> = (0..nx * ny).map(|_| rng.f64()).collect();
    let v = |i: usize, j: usize| red[j * nx + i];
    let mut salida = vec![0.0; w * h];
    for y in 0..h {
        let fy = y as f64 / escala;
        let iy = fy as usize;
        let ty = suave(fy - iy as f64);
        for x in 0..w {
            let fx = x as f64 / escala;
            let ix = fx as usize;
            let tx = suave(fx - ix as f64);
            let arriba = v(ix, iy) * (1.0 - tx) + v(ix + 1, iy) * tx;
            let abajo = v(ix, iy + 1) * (1.0 - tx) + v(ix + 1, iy + 1) * tx;
            salida[y * w + x] = arriba * (1.0 - ty) + abajo * ty;
        }
    }
    salida
}

const PASOS: [(isize, isize, f64); 8] = [
    (-1, 0, 1.0), (1, 0, 1.0), (0, -1, 1.0), (0, 1, 1.0),
    (-1, -1, std::f64::consts::SQRT_2), (1, -1, std::f64::consts::SQRT_2),
    (-1, 1, std::f64::consts::SQRT_2), (1, 1, std::f64::consts::SQRT_2),
];

/// Dijkstra de 8 vecinos. Los tiempos son ≥ 0 y finitos, así que sus bits `f64` ordenan igual
/// que los valores y sirven de clave del montículo sin envoltorio.
fn llegadas(coste: &[f64], w: usize, h: usize, semillas: &[(usize, f64)]) -> Vec<f64> {
    let mut llegada = vec![f64::INFINITY; w * h];
    let mut monticulo = BinaryHeap::new();
    for &(i, t0) in semillas {
        if t0 < llegada[i] {
            llegada[i] = t0;
            monticulo.push(Reverse((t0.to_bits(), i)));
        }
    }
    while let Some(Reverse((bits, i))) = monticulo.pop() {
        let t = f64::from_bits(bits);
        if t != llegada[i] {
            continue;
        }
        let (x, y) = ((i % w) as isize, (i / w) as isize);
        for &(dx, dy, d) in &PASOS {
            let (nx, ny) = (x + dx, y + dy);
            if nx < 0 || ny < 0 || nx >= w as isize || ny >= h as isize {
                continue;
            }
            let j = ny as usize * w + nx as usize;
            let candidato = t + (coste[i] + coste[j]) * 0.5 * d;
            if candidato < llegada[j] {
                llegada[j] = candidato;
                monticulo.push(Reverse((candidato.to_bits(), j)));
            }
        }
    }
    llegada
}

/// Puesto de cada celda en el orden de llegada, normalizado a 0..1 (orden estable).
fn ordenar_por_area(llegada: &[f64]) -> Vec<f32> {
    let n = llegada.len();
    let mut indices: Vec<usize> = (0..n).collect();
    indices.sort_by(|&a, &b| llegada[a].total_cmp(&llegada[b]));
    let mut puesto = vec![0.0f32; n];
    let divisor = (n.max(2) - 1) as f32;
    for (p, &i) in indices.iter().enumerate() {
        puesto[i] = p as f32 / divisor;
    }
    puesto
}

/// Gaussiano separable con los bordes repetidos.
fn suavizar(v: &[f32], w: usize, h: usize, sigma: f32) -> Vec<f32> {
    let r = (3.0 * sigma) as isize + 1;
    let mut nucleo: Vec<f32> = (-r..=r).map(|x| (-(x * x) as f32 / (2.0 * sigma * sigma)).exp()).collect();
    let suma: f32 = nucleo.iter().sum();
    nucleo.iter_mut().for_each(|k| *k /= suma);
    let pasada = |fuente: &[f32], horizontal: bool| -> Vec<f32> {
        let mut salida = vec![0.0f32; w * h];
        for y in 0..h {
            for x in 0..w {
                let mut acc = 0.0;
                for (k, peso) in nucleo.iter().enumerate() {
                    let o = k as isize - r;
                    let (sx, sy) = if horizontal {
                        ((x as isize + o).clamp(0, w as isize - 1) as usize, y)
                    } else {
                        (x, (y as isize + o).clamp(0, h as isize - 1) as usize)
                    };
                    acc += fuente[sy * w + sx] * peso;
                }
                salida[y * w + x] = acc;
            }
        }
        salida
    };
    let horizontal = pasada(v, true);
    pasada(&horizontal, false).into_iter().map(|x| x.clamp(0.0, 1.0)).collect()
}

pub fn generar(ancho: usize, alto: usize, semilla: u64) -> Mapa {
    let (w, h) = (ancho.max(1), alto.max(1));
    let mut rng = fastrand::Rng::with_seed(semilla);
    let e1 = uniforme(&mut rng, 18.0, 65.0);
    let e2 = uniforme(&mut rng, 7.0, 20.0);
    let e3 = uniforme(&mut rng, 2.0, 6.0);
    let (n1, n2, n3) = (
        ruido_valor(&mut rng, w, h, e1),
        ruido_valor(&mut rng, w, h, e2),
        ruido_valor(&mut rng, w, h, e3),
    );
    let k = uniforme(&mut rng, 5.0, 9.0);
    let grano = uniforme(&mut rng, 0.15, 0.65);
    let coste: Vec<f64> = (0..w * h)
        .map(|i| {
            let n = 0.52 * n1[i] + 0.30 * n2[i] + 0.18 * n3[i];
            0.12 + (k * (n - 0.5)).exp() + grano * rng.f64()
        })
        .collect();
    let colonias = rng.usize(6..13);
    let retraso_max = ((w * h) as f64).sqrt() * 0.12;
    let semillas: Vec<(usize, f64)> = (0..colonias)
        .map(|_| {
            let x = ((uniforme(&mut rng, 0.06, 0.94) * w as f64) as usize).min(w - 1);
            let y = ((uniforme(&mut rng, 0.08, 0.92) * h as f64) as usize).min(h - 1);
            (y * w + x, uniforme(&mut rng, 0.0, retraso_max))
        })
        .collect();
    let llegada = ordenar_por_area(&llegadas(&coste, w, h, &semillas));
    let liso = suavizar(&llegada, w, h, 2.5);
    Mapa { ancho: w, alto: h, llegada, liso }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dimensiones_siguen_el_aspecto() {
        assert_eq!(dimensiones(1920, 1200), (480, 300));
        assert_eq!(dimensiones(2560, 1440), (640, 360));
        assert_eq!(dimensiones(1, 1), (1, 1));
    }

    #[test]
    fn determinista_con_la_misma_semilla() {
        let a = generar(80, 50, 7);
        let b = generar(80, 50, 7);
        assert_eq!(a.llegada, b.llegada);
        assert_ne!(a.llegada, generar(80, 50, 8).llegada);
    }

    #[test]
    fn ordenado_por_area() {
        let m = generar(80, 50, 3);
        let n = m.llegada.len();
        assert_eq!(n, 80 * 50);
        let mut v = m.llegada.clone();
        v.sort_by(f32::total_cmp);
        for (i, x) in v.iter().enumerate() {
            assert!((x - i as f32 / (n - 1) as f32).abs() < 1e-5);
        }
    }

    #[test]
    fn liso_en_rango() {
        let m = generar(80, 50, 3);
        assert_eq!(m.liso.len(), 80 * 50);
        assert!(m.liso.iter().all(|v| (0.0..=1.0).contains(v)));
    }

    #[test]
    fn tamano_real_rapido() {
        let t = std::time::Instant::now();
        let m = generar(480, 300, 1);
        assert_eq!(m.llegada.len(), 480 * 300);
        // Con opt-level 1 de dev; en release es ~5x menos.
        assert!(t.elapsed().as_millis() < 1500, "{:?}", t.elapsed());
    }
}
