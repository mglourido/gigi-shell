//! Lo que awww muestra ahora en cada salida, y el relevo instantáneo por debajo de la capa.

use crate::fallo::Fallo;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};

#[derive(Debug, PartialEq)]
pub struct SalidaAwww {
    pub nombre: String,
    pub imagen: Option<PathBuf>,
}

/// Una línea por salida: `": eDP-1: 1536x960, scale: 1.25, currently displaying: image: /ruta"`.
/// El nombre es lo que hay entre el primer `": "` y el siguiente `':'`. Una salida que muestra un
/// color (arranque sin caché, monitor recién conectado) no tiene imagen de la que partir.
pub fn parsear_query(texto: &str) -> Vec<SalidaAwww> {
    const IMAGEN: &str = "currently displaying: image: ";
    texto
        .lines()
        .filter(|l| !l.trim().is_empty())
        .filter_map(|linea| {
            let resto = linea.split_once(": ").map_or(linea, |(_, r)| r);
            let nombre = resto.split(':').next()?.trim();
            if nombre.is_empty() {
                return None;
            }
            let imagen = linea
                .split_once(IMAGEN)
                .map(|(_, ruta)| PathBuf::from(ruta.trim_end()))
                .filter(|ruta| !ruta.as_os_str().is_empty());
            Some(SalidaAwww { nombre: nombre.to_string(), imagen })
        })
        .collect()
}

pub fn consultar() -> Result<Vec<SalidaAwww>, Fallo> {
    let salida = Command::new("awww")
        .arg("query")
        .stderr(Stdio::null())
        .output()
        .map_err(|e| Fallo::Error(format!("awww query: {e}")))?;
    if !salida.status.success() {
        return Err(Fallo::Error("awww query falló (¿awww-daemon caído?)".into()));
    }
    Ok(parsear_query(&String::from_utf8_lossy(&salida.stdout)))
}

/// Cambia el fondo de awww al instante: la capa ya lo tapa entero, así que no hace falta su
/// transición. Se aplica a TODAS las salidas, también a las que no se animan.
pub fn lanzar_relevo(nuevo: &Path) -> Result<Child, Fallo> {
    Command::new("awww")
        .arg("img")
        .arg(nuevo)
        .args(["--transition-type", "none"])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| Fallo::Error(format!("awww img: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn salida_con_imagen() {
        let s = parsear_query(": eDP-1: 1536x960, scale: 1.25, currently displaying: image: /home/u/Wallpapers/a b.jpg\n");
        assert_eq!(s, vec![SalidaAwww { nombre: "eDP-1".into(), imagen: Some(PathBuf::from("/home/u/Wallpapers/a b.jpg")) }]);
    }

    #[test]
    fn salida_con_color_no_tiene_imagen() {
        let s = parsear_query(": HDMI-A-1: 1920x1080, scale: 1, currently displaying: color: 000000\n");
        assert_eq!(s, vec![SalidaAwww { nombre: "HDMI-A-1".into(), imagen: None }]);
    }

    #[test]
    fn varias_salidas_y_lineas_vacias() {
        let s = parsear_query("\n: eDP-1: 1x1, scale: 1, currently displaying: image: /a.png\n\n: DP-2: 1x1, scale: 1, currently displaying: image: /b.png\n");
        assert_eq!(s.len(), 2);
        assert_eq!(s[1].nombre, "DP-2");
        assert_eq!(s[1].imagen.as_deref(), Some(Path::new("/b.png")));
    }

    /// Contrato con el awww instalado (solo consulta): si cambia el formato de `query`, la
    /// transición deja de animarse sin más aviso que el fundido de reserva.
    #[test]
    fn entiende_el_query_del_awww_instalado() {
        let Ok(salida) = Command::new("awww").arg("query").output() else { return };
        if !salida.status.success() {
            return; // sin demonio (fuera de la sesión): nada que comprobar
        }
        let texto = String::from_utf8_lossy(&salida.stdout);
        let salidas = parsear_query(&texto);
        assert_eq!(salidas.len(), texto.lines().filter(|l| !l.trim().is_empty()).count(), "{texto}");
        for (s, linea) in salidas.iter().zip(texto.lines()) {
            // Un nombre de conector: ni vacío, ni con el tamaño pegado.
            assert!(!s.nombre.is_empty() && !s.nombre.contains([' ', ',']), "{linea}");
            assert!(s.imagen.is_some() || linea.contains("color:"), "no saca la imagen de: {linea}");
        }
    }
}
