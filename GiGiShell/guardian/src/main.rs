// gigishell-guardian: daemon de protección de archivos (LSM/BPF) de GiGiShell.
//
//   (sin argumentos)   el daemon; lo arranca la unidad systemd, que pone GUARDIAN_UID.
//   --tras-parada      ExecStopPost de la unidad: desactiva un anclaje huérfano sin reabrir
//                      todo el esqueleto.
//   --depurar          protege UN fichero a mano y saca por stdout lo que pasa por el BPF y por
//                      fanotify; lo usa `pruebas/riesgos.sh` para verificar las asunciones del diseño.
mod arranque;
mod bpf;
mod categorias;
mod daemon;
mod depurar;
mod fanotify;
mod historial;
mod ipc;
mod motor;
mod politica;
mod proceso;
mod protocolo;
mod senales;
mod tipos;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if let Err(e) = ejecutar(&args) {
        eprintln!("gigishell-guardian: {e}");
        std::process::exit(1);
    }
}

fn ejecutar(args: &[String]) -> Result<(), String> {
    match args.first().map(String::as_str) {
        None => {
            let uid = std::env::var("GUARDIAN_UID")
                .map_err(|_| "falta GUARDIAN_UID (el UID del usuario; lo pone la unidad systemd)")?
                .parse::<u32>()
                .map_err(|_| "GUARDIAN_UID no es un número")?;
            daemon::ejecutar(uid)
        }
        Some("--depurar") => depurar::ejecutar(&args[1..]),
        Some("--tras-parada") => bpf::tras_parada(),
        Some(otro) => Err(format!("opción desconocida: {otro}")),
    }
}
