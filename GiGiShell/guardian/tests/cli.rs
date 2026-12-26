//! La línea de órdenes del daemon en lo que no llega a tocar el kernel: sin root, sin BPF y sin
//! socket. Nunca se le da un `GUARDIAN_UID` válido ni `--tras-parada`.

use std::process::Command;

fn lanzar(argumentos: &[&str], uid: Option<&str>) -> (i32, String) {
    let mut orden = Command::new(env!("CARGO_BIN_EXE_gigishell-guardian"));
    orden.args(argumentos).env_clear();
    if let Some(uid) = uid {
        orden.env("GUARDIAN_UID", uid);
    }
    let salida = orden.output().unwrap();
    (salida.status.code().unwrap(), String::from_utf8_lossy(&salida.stderr).into_owned())
}

#[test]
fn sin_un_uid_valido_o_con_una_opcion_desconocida_sale_con_1_explicandolo() {
    for (argumentos, uid, motivo) in [
        (&[][..], None, "falta GUARDIAN_UID"),
        (&[][..], Some("yo"), "no es un número"),
        (&[][..], Some("-1"), "no es un número"),
        // La plantilla de la unidad sin sustituir (`instalar.sh` cambia `__UID__`).
        (&[][..], Some("__UID__"), "no es un número"),
        (&["--parar"][..], Some("1000"), "opción desconocida: --parar"),
        (&["--depurar"][..], None, "uso: --depurar"),
        (&["--depurar", "/x", "--auto", "quizas"][..], None, "valor inválido"),
        (&["--depurar", "/x", "--conceder", "/usr/bin/x"][..], None, "formato inválido"),
    ] {
        let (codigo, error) = lanzar(argumentos, uid);
        assert_eq!(codigo, 1, "{argumentos:?}: {error}");
        assert!(error.contains(motivo), "{argumentos:?}: {error}");
    }
}
