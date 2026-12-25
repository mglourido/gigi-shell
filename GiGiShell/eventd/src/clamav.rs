//! Cómo se llama a `clamscan` y qué significa lo que responde.
//!
//! ClamAV da por LIMPIO («OK», código 0) lo que supera sus límites y lo que no puede abrir
//! por llevar contraseña. `OPCIONES` hace que lo diga, y aquí se traduce a «sin analizar»:
//! no es malware, pero tampoco se puede sellar como limpio. Las mismas opciones están en
//! `hypr/scripts/lib/clamav.sh`: si cambian aquí, cambiarlas allí.

/// El tiempo por fichero se queda en los 120 s de fábrica: acota los ZIP bomba.
pub const OPCIONES: [&str; 8] = [
    "clamscan",
    "--no-summary",
    "--max-filesize=2147483647",
    "--max-scansize=2147483647",
    "--max-files=1000000",
    "--max-recursion=100",
    "--alert-exceeds-max=yes",
    "--alert-encrypted-archive=yes",
];

/// Por qué un fichero quedó sin analizar.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Motivo {
    /// El motor falló con él y se agotaron los reintentos.
    Reintentos,
    /// Superó un límite de ClamAV (tamaño, tiempo, ficheros o anidamiento).
    Limite,
    /// Comprimido con contraseña.
    Cifrado,
}

/// Línea `ruta: Heuristics.… FOUND` que no es una amenaza sino un «no lo he mirado entero».
/// Si el fichero trae además una firma real, ClamAV informa de esa en su lugar. Sobre
/// bytes, como las rutas; la firma va tras el ÚLTIMO «: », que la ruta puede llevar otros.
pub fn no_analizable(linea: &[u8]) -> Option<(&[u8], Motivo)> {
    let cuerpo = linea.strip_suffix(b" FOUND")?;
    let i = cuerpo.windows(2).rposition(|w| w == b": ")?;
    let (ruta, nombre) = (&cuerpo[..i], &cuerpo[i + 2..]);
    if nombre.starts_with(b"Heuristics.Limits.Exceeded") {
        Some((ruta, Motivo::Limite))
    } else if nombre.starts_with(b"Heuristics.Encrypted.") {
        Some((ruta, Motivo::Cifrado))
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn motivos() {
        let m = |l: &'static str| no_analizable(l.as_bytes()).map(|(r, m)| (std::str::from_utf8(r).unwrap(), m));
        assert_eq!(m("/d/a: b.zip: Heuristics.Limits.Exceeded.MaxFiles FOUND"), Some(("/d/a: b.zip", Motivo::Limite)));
        assert_eq!(m("/d/c.7z: Heuristics.Encrypted.7Zip FOUND"), Some(("/d/c.7z", Motivo::Cifrado)));
        assert_eq!(m("/d/e.com: Eicar-Test-Signature FOUND"), None);
        assert_eq!(m("/d/x: Heuristics.Encrypted.Zip.txt: OK"), None);
        assert_eq!(m("/d/Heuristics.Encrypted.Zip: Eicar-Test-Signature FOUND"), None, "cuenta la firma, no el nombre");
        assert_eq!(m("/d/x.exe: Heuristics.Broken.Executable FOUND"), None, "otras heurísticas sí son avisos");
        assert_eq!(no_analizable(b"/d/caf\xe9.zip: Heuristics.Encrypted.Zip FOUND"), Some((&b"/d/caf\xe9.zip"[..], Motivo::Cifrado)));
    }
}
