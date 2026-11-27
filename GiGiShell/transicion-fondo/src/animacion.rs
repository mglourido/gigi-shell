//! Cuándo se enseña la capa, cuándo cambia awww por debajo y cuándo se aparta. Puro: recibe el
//! reloj y devuelve qué hacer, así se prueba sin compositor.
//!
//! 1. fundido de entrada (FUNDIDO). Invisible: en t≈0 la capa ES el fondo viejo.
//! 2. al acabar el fundido se pide el relevo (`awww img --transition-type none`).
//! 3. `t` corre de 0 a 1 en la duración del modo desde el principio, a la vez que el fundido.
//! 4. con t = 1, se espera a que awww confirme + MARGEN_RELEVO (dos fotogramas para presentar).
//!    Si awww no confirma en ESPERA_MAX_RELEVO desde que se pidió, la capa se aparta igual
//!    (`relevo_ok = false`); main.rs espera entonces al hijo y sale con 0 si awww acaba bien.
//! 5. fundido de salida y fin.

// pocket-dots usa 1,8 s; aquí 0,8 s, a petición del usuario (se hacía lenta).
pub const DURACION_CONTAGIO: f64 = 0.8;
// pocket-dots usa 2 s. El perfil va por fases (trazo, relleno, mundo) y con 0,8 s el trazo
// duraría un cuarto de segundo. Valor de partida, sin medir con el usuario.
pub const DURACION_PERFIL: f64 = 1.2;
pub const FUNDIDO: f64 = 0.13;
pub const MARGEN_RELEVO: f64 = 0.04;
pub const ESPERA_MAX_RELEVO: f64 = 2.5;

#[derive(Debug, PartialEq)]
pub struct Paso {
    pub t: f32,
    pub fade: f32,
    pub pedir_relevo: bool,
    pub terminado: bool,
    pub relevo_ok: bool,
}

fn salida_suave(x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    1.0 - (1.0 - x) * (1.0 - x)
}

pub struct Animacion {
    inicio: f64,
    duracion: f64,
    relevo_pedido_en: Option<f64>,
    relevo_listo_en: Option<f64>,
    salida_en: Option<f64>,
}

impl Animacion {
    pub fn nueva(ahora: f64, duracion: f64) -> Self {
        Animacion { inicio: ahora, duracion, relevo_pedido_en: None, relevo_listo_en: None, salida_en: None }
    }

    pub fn relevo_confirmado(&mut self, ahora: f64) {
        self.relevo_listo_en.get_or_insert(ahora);
    }

    pub fn avanzar(&mut self, ahora: f64) -> Paso {
        let e = ahora - self.inicio;
        let mut pedir_relevo = false;
        if self.relevo_pedido_en.is_none() && e >= FUNDIDO {
            self.relevo_pedido_en = Some(ahora);
            pedir_relevo = true;
        }
        if self.salida_en.is_none() && e >= self.duracion {
            let listo = self.relevo_listo_en.is_some_and(|r| ahora - r >= MARGEN_RELEVO);
            let agotado = self.relevo_pedido_en.is_some_and(|p| ahora - p >= ESPERA_MAX_RELEVO);
            if listo || agotado {
                self.salida_en = Some(ahora);
            }
        }
        let fade = match self.salida_en {
            Some(s) => 1.0 - salida_suave((ahora - s) / FUNDIDO),
            None => salida_suave(e / FUNDIDO),
        };
        let terminado = self.salida_en.is_some_and(|s| ahora - s >= FUNDIDO);
        Paso {
            t: (e / self.duracion).clamp(0.0, 1.0) as f32,
            fade: fade as f32,
            pedir_relevo,
            terminado,
            relevo_ok: self.relevo_listo_en.is_some(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empieza_invisible_y_sin_relevo() {
        let mut a = Animacion::nueva(10.0, DURACION_CONTAGIO);
        let p = a.avanzar(10.0);
        assert_eq!((p.t, p.fade, p.pedir_relevo, p.terminado), (0.0, 0.0, false, false));
    }

    #[test]
    fn pide_el_relevo_una_sola_vez_al_cubrir() {
        let mut a = Animacion::nueva(0.0, DURACION_CONTAGIO);
        assert!(!a.avanzar(0.1).pedir_relevo);
        let p = a.avanzar(0.13);
        assert!(p.pedir_relevo);
        assert!((p.fade - 1.0).abs() < 1e-6);
        assert!(!a.avanzar(0.14).pedir_relevo);
    }

    #[test]
    fn t_avanza_con_el_reloj() {
        let mut a = Animacion::nueva(0.0, DURACION_CONTAGIO);
        a.avanzar(0.13);
        let p = a.avanzar(0.4);
        assert!((p.t - 0.5).abs() < 1e-6);
        assert_eq!(p.fade, 1.0);
    }

    #[test]
    fn sin_confirmar_se_queda_tapando() {
        let mut a = Animacion::nueva(0.0, DURACION_CONTAGIO);
        a.avanzar(0.13);
        let p = a.avanzar(2.0);
        assert_eq!((p.t, p.fade, p.terminado), (1.0, 1.0, false));
    }

    #[test]
    fn confirmado_sale_tras_el_margen_y_el_fundido() {
        let mut a = Animacion::nueva(0.0, DURACION_CONTAGIO);
        a.avanzar(0.13);
        a.relevo_confirmado(0.3);
        let p = a.avanzar(0.8);
        assert_eq!(p.fade, 1.0);
        let p = a.avanzar(0.8 + 0.065);
        assert!(p.fade > 0.0 && p.fade < 1.0);
        // 0.131 y no 0.13: la resta en coma flotante puede quedarse en 0.12999…
        let p = a.avanzar(0.8 + 0.131);
        assert!(p.terminado && p.relevo_ok);
        assert_eq!(p.fade, 0.0);
    }

    #[test]
    fn confirmado_tarde_respeta_el_margen() {
        let mut a = Animacion::nueva(0.0, DURACION_CONTAGIO);
        a.avanzar(0.13);
        a.avanzar(1.9);
        a.relevo_confirmado(2.0);
        assert_eq!(a.avanzar(2.02).fade, 1.0);
        let p = a.avanzar(2.041);
        assert_eq!(p.fade, 1.0);
        assert!(a.avanzar(2.041 + 0.131).terminado);
    }

    #[test]
    fn awww_mudo_se_aparta_sin_relevo_ok() {
        let mut a = Animacion::nueva(0.0, DURACION_CONTAGIO);
        a.avanzar(0.13);
        // pedido en 0.13: agotado a partir de 2.63
        assert!(!a.avanzar(2.6).terminado);
        a.avanzar(2.7);
        let p = a.avanzar(2.7 + 0.131);
        assert!(p.terminado);
        assert!(!p.relevo_ok);
    }
}
