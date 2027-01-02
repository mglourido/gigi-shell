import Gio from "gi://Gio"
import GLib from "gi://GLib"

const AYUDANTE = `${GLib.get_home_dir()}/.local/bin/gigishell-vista-escritorio`

export interface ProcesoCapturaEscritorio {
  salida: Gio.InputStream
  entrada: Gio.OutputStream
  detener: () => void
}

/** Lanza el ayudante compartido con los tubos que usan ambos lectores de
 * captura. El framing del stdout sigue siendo responsabilidad de cada cliente:
 * las miniaturas en vivo y la vista de sesiones hablan protocolos distintos. */
export function iniciarProcesoCapturaEscritorio(argumentos: readonly string[]): ProcesoCapturaEscritorio {
  const proceso = Gio.Subprocess.new(
    [AYUDANTE, ...argumentos],
    Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE,
  )
  return {
    salida: proceso.get_stdout_pipe()!,
    entrada: proceso.get_stdin_pipe()!,
    detener: () => proceso.force_exit(),
  }
}
