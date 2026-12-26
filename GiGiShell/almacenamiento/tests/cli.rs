//! La línea de órdenes que usan Ajustes > Almacenamiento y `limpieza-arranque.sh`, con un HOME de
//! juguete. Nunca `analizar categorias`: pide al helper de root la lista de instantáneas.

use std::path::{Path, PathBuf};
use std::process::{Command, Output};

struct Casa(PathBuf);

impl Casa {
    fn new(nombre: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("gigi-almacen-{}-{nombre}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Casa(dir)
    }

    fn fichero(&self, rel: &str, bytes: usize) -> PathBuf {
        let ruta = self.0.join(rel);
        std::fs::create_dir_all(ruta.parent().unwrap()).unwrap();
        std::fs::write(&ruta, vec![b'x'; bytes]).unwrap();
        ruta
    }

    fn correr(&self, args: &[&str]) -> Output {
        Command::new(env!("CARGO_BIN_EXE_gigishell-almacenamiento"))
            .args(args)
            .env_clear()
            .env("HOME", &self.0)
            .env("PATH", "/usr/bin")
            .output()
            .unwrap()
    }

    fn texto(&self, args: &[&str]) -> String {
        let salida = self.correr(args);
        assert!(salida.status.success(), "{args:?}: {salida:?}");
        String::from_utf8(salida.stdout).unwrap()
    }
}

impl Drop for Casa {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn listar_da_una_accion_por_linea() {
    let casa = Casa::new("listar");
    let texto = casa.texto(&["limpiar", "--listar"]);
    let acciones: Vec<&str> = texto.lines().collect();
    assert!(acciones.len() > 8);
    for esperada in ["miniaturas", "cacheUsuario", "papelera", "cachePaquetes", "rutasPersonalizadas"] {
        assert!(acciones.contains(&esperada), "falta {esperada}: {acciones:?}");
    }
}

#[test]
fn limpiar_libera_lo_pedido_y_contesta_en_json() {
    let casa = Casa::new("limpiar");
    let miniatura = casa.fichero(".cache/thumbnails/large/x.png", 64 * 1024);
    let ajena = casa.fichero(".cache/app/datos", 1024);
    let salida: serde_json::Value = serde_json::from_str(&casa.texto(&["limpiar", "miniaturas"])).unwrap();
    let r = &salida.as_array().unwrap()[0];
    assert_eq!((&r["accion"], &r["estado"]), (&"miniaturas".into(), &"ok".into()), "{r}");
    assert!(r["liberado"].as_u64().unwrap() >= 64 * 1024, "{r}");
    // Las claves que leen `limpieza.ts` y `limpieza-arranque.sh`.
    for clave in ["recuperado", "mensaje", "reintentar"] {
        assert!(r.get(clave).is_some(), "falta {clave}: {r}");
    }
    assert!(!miniatura.exists() && ajena.exists());
}

#[test]
fn validar_una_ruta_contesta_por_codigo_de_salida() {
    let casa = Casa::new("validar");
    casa.fichero("descargas-viejas/a", 1);
    let buena = casa.0.join("descargas-viejas");
    let texto = casa.texto(&["limpiar", "--validar-ruta", buena.to_str().unwrap()]);
    assert_eq!(Path::new(texto.trim()), buena.canonicalize().unwrap());
    for mala in ["/", "/etc", casa.0.to_str().unwrap(), "relativa", ""] {
        let salida = casa.correr(&["limpiar", "--validar-ruta", mala]);
        assert_eq!(salida.status.code(), Some(1), "{mala:?}: {salida:?}");
        assert!(salida.stdout.is_empty() && !salida.stderr.is_empty(), "{mala:?}");
    }
}

#[test]
fn un_uso_erroneo_sale_con_2_sin_hacer_nada() {
    let casa = Casa::new("uso");
    let miniatura = casa.fichero(".cache/thumbnails/x.png", 1);
    for args in [&[][..], &["limpiar"], &["analizar", "nada"], &["borrar", "miniaturas"]] {
        let salida = casa.correr(args);
        assert_eq!(salida.status.code(), Some(2), "{args:?}");
        assert!(salida.stdout.is_empty(), "{args:?}");
    }
    assert!(miniatura.exists());
    assert_eq!(casa.texto(&["--version"]).trim(), env!("CARGO_PKG_VERSION"));
}
