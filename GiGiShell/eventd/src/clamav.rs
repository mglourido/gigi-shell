//! Cómo se llama a `clamscan` y qué significa cada línea que responde.
//!
//! ClamAV da por LIMPIO («OK», código 0) lo que supera sus límites y lo que no puede abrir
//! por llevar contraseña. `OPCIONES` hace que lo diga, y aquí se traduce a «sin analizar»:
//! no es malware, pero tampoco se puede sellar como limpio. Las mismas opciones están en
//! `hypr/scripts/lib/clamav.sh`: si cambian aquí, cambiarlas allí.

/// El tiempo por fichero lo añade `motor.rs`, según lo que haya en el lote.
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

/// Tamaño máximo de fichero que ClamAV admite.
pub const TOPE_FICHERO: u64 = 2_147_483_647;

/// Por qué un fichero quedó sin analizar.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Motivo {
    /// El motor falló con él (ilegible, error suyo).
    Error,
    /// Superó un límite de ClamAV (tamaño, ficheros o anidamiento).
    Limite,
    /// Comprimido con contraseña.
    Cifrado,
    /// Tardaba más de lo permitido.
    Tiempo,
    /// Pesa más que el máximo del análisis automático.
    Peso,
    /// No hay disco libre para descomprimirlo por tandas.
    Disco,
    /// Lo canceló el usuario.
    Cancelado,
}

impl Motivo {
    /// El nombre con el que lo lee Ajustes (`textos/ajustes/seguridad.json`).
    pub fn clave(self) -> &'static str {
        match self {
            Motivo::Error => "error",
            Motivo::Limite => "limite",
            Motivo::Cifrado => "cifrado",
            Motivo::Tiempo => "tiempo",
            Motivo::Peso => "peso",
            Motivo::Disco => "disco",
            Motivo::Cancelado => "cancelado",
        }
    }
}

#[derive(Debug, PartialEq)]
pub enum Veredicto {
    Limpio,
    Amenaza(String),
    SinAnalizar(Motivo),
}

/// Una línea de resultado (sin el `\n`). `None` si no lo es: errores, avisos. Sobre BYTES,
/// como las rutas; se corta por el ÚLTIMO «: », que la ruta puede llevar otros y el
/// veredicto no. Si un fichero trae una firma real y además un límite superado, ClamAV
/// informa solo de la firma.
pub fn interpretar(linea: &[u8]) -> Option<(&[u8], Veredicto)> {
    let (cuerpo, encontrado) = match linea.strip_suffix(b" FOUND") {
        Some(c) => (c, true),
        None => (linea, false),
    };
    let i = cuerpo.windows(2).rposition(|w| w == b": ")?;
    let (ruta, resto) = (&cuerpo[..i], &cuerpo[i + 2..]);
    let v = match (encontrado, resto) {
        (false, b"OK" | b"Empty file") => Veredicto::Limpio,
        (false, _) => return None,
        (true, r) if r.starts_with(b"Heuristics.Limits.Exceeded.MaxScanTime") => Veredicto::SinAnalizar(Motivo::Tiempo),
        (true, r) if r.starts_with(b"Heuristics.Limits.Exceeded") => Veredicto::SinAnalizar(Motivo::Limite),
        (true, r) if r.starts_with(b"Heuristics.Encrypted.") => Veredicto::SinAnalizar(Motivo::Cifrado),
        (true, r) => Veredicto::Amenaza(String::from_utf8_lossy(r).into_owned()),
    };
    Some((ruta, v))
}

/// ¿El stderr de un rc 2 es la base de firmas (ausente, vacía o corrupta) y no un
/// fichero suelto? `LibClamAV Error: cli_loaddbdir: No supported database files
/// found`, `cl_load()`… Solo en líneas de la librería: los errores de fichero empiezan
/// por la RUTA, y una descarga llamada `database.sql` no debe parecer la base.
pub fn error_de_firmas(stderr: &[u8]) -> bool {
    String::from_utf8_lossy(stderr).lines().any(|l| {
        l.strip_prefix("LibClamAV Error:").is_some_and(|r| {
            let r = r.to_lowercase();
            r.contains("database") || r.contains("load")
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn veredictos() {
        let v = |l: &'static str| interpretar(l.as_bytes()).map(|(r, v)| (std::str::from_utf8(r).unwrap(), v));
        let am = |s: &str| Veredicto::Amenaza(s.into());
        assert_eq!(v("/d/a.txt: OK"), Some(("/d/a.txt", Veredicto::Limpio)));
        assert_eq!(v("/d/vacio: Empty file"), Some(("/d/vacio", Veredicto::Limpio)));
        assert_eq!(v("/d/raro: b.exe: Win.Test.EICAR_HDB-1 FOUND"), Some(("/d/raro: b.exe", am("Win.Test.EICAR_HDB-1"))));
        assert_eq!(v("/d/a: b.zip: Heuristics.Limits.Exceeded.MaxFiles FOUND"), Some(("/d/a: b.zip", Veredicto::SinAnalizar(Motivo::Limite))));
        assert_eq!(v("/d/l.zip: Heuristics.Limits.Exceeded.MaxScanTime FOUND"), Some(("/d/l.zip", Veredicto::SinAnalizar(Motivo::Tiempo))));
        assert_eq!(v("/d/c.7z: Heuristics.Encrypted.7Zip FOUND"), Some(("/d/c.7z", Veredicto::SinAnalizar(Motivo::Cifrado))));
        assert_eq!(v("/d/Heuristics.Encrypted.Zip: Eicar-Test-Signature FOUND"), Some(("/d/Heuristics.Encrypted.Zip", am("Eicar-Test-Signature"))));
        assert_eq!(v("/d/x.exe: Heuristics.Broken.Executable FOUND"), Some(("/d/x.exe", am("Heuristics.Broken.Executable"))));
        assert_eq!(v("/d/ilegible: Access denied"), None);
        assert_eq!(v("/d/g.bin: Virus(es) detected ERROR"), None);
        assert_eq!(v("sin separador"), None);
        assert_eq!(interpretar(b"/d/caf\xe9.zip: OK"), Some((&b"/d/caf\xe9.zip"[..], Veredicto::Limpio)));
    }

    #[test]
    fn firmas_frente_a_fichero_suelto() {
        assert!(error_de_firmas(b"LibClamAV Error: cli_loaddbdir: No supported database files found in /var/lib/clamav\nERROR: Can't open file or directory\n"));
        assert!(!error_de_firmas(b"/d/x.txt: No such file or directory\nWARNING: /d/x.txt: Can't access file\n"));
        assert!(!error_de_firmas(b"ERROR: Could not connect to clamd on LocalSocket /run/clamav/clamd.ctl\n"));
        assert!(!error_de_firmas(b"/d/database.sql: No such file or directory\nWARNING: /d/database.sql: Can't access file\n"));
    }
}
