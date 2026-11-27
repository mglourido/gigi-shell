//! Los cuatro desenlaces que ve `wallpaper.sh`. Cualquier código distinto de 0 (y de 143, que es
//! SIGTERM: lo reemplazó otro cambio) le hace aplicar el fondo con el fundido de awww.

#[derive(Debug)]
pub enum Fallo {
    /// Argumentos inválidos. Código 2.
    Uso(String),
    /// El compositor no ofrece layer-shell, o no hay EGL/GLES 3. Código 3.
    SinSoporte(String),
    /// Cualquier otra cosa: imagen ilegible, carga lenta, awww falló. Código 1.
    Error(String),
}

impl Fallo {
    pub fn codigo(&self) -> u8 {
        match self {
            Fallo::Error(_) => 1,
            Fallo::Uso(_) => 2,
            Fallo::SinSoporte(_) => 3,
        }
    }

    pub fn mensaje(&self) -> &str {
        match self {
            Fallo::Error(m) | Fallo::Uso(m) | Fallo::SinSoporte(m) => m,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codigos() {
        assert_eq!(Fallo::Error("x".into()).codigo(), 1);
        assert_eq!(Fallo::Uso("x".into()).codigo(), 2);
        assert_eq!(Fallo::SinSoporte("x".into()).codigo(), 3);
    }
}
