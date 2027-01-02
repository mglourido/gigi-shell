// `curl` con datos o cabeceras que no pueden ir en los argumentos, porque los vería cualquiera con
// `ps`: entran por la entrada estándar como fichero de configuración (`-K -`). Falla igual que
// `execAsync`: con un código de salida distinto de 0 la promesa se rechaza.
import Gio from "gi://Gio"

const comillas = (v: string) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`

/** `datos` viajan como `-d` y `cabeceras` como `-H`, en el orden dado. */
export function curlSecreto(args: string[], datos: string[], cabeceras: string[] = []): Promise<string> {
  return new Promise((resolver, rechazar) => {
    const curl = Gio.Subprocess.new(
      ["curl", "-q", "--proto", "=https", "--connect-timeout", "5", ...args, "-K", "-"],
      Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE,
    )
    const configuracion = [
      ...datos.map((d) => `data = ${comillas(d)}\n`),
      ...cabeceras.map((c) => `header = ${comillas(c)}\n`),
    ].join("")
    curl.communicate_utf8_async(configuracion, null, (_origen, resultado) => {
      try {
        const [, salida] = curl.communicate_utf8_finish(resultado)
        if (curl.get_successful()) resolver(salida ?? "")
        else rechazar(new Error(`curl salió con ${curl.get_exit_status()}`))
      } catch (e) { rechazar(e) }
    })
  })
}
