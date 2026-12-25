// servicios/seguridad/virustotal.ts — la clave de VirusTotal, desde Ajustes > Seguridad > Antivirus.
//
// Quien consulta es gigishell-eventd (`eventd/src/virustotal.rs`), que relee el fichero en cada
// análisis: guardarla lo activa y borrarla lo apaga, sin reiniciar nada. Aquí se comprueba una vez
// al guardarla: una clave mala no daría ningún error visible, solo analizaría siempre ClamAV.
//
// La clave va a `curl` por stdin: en los argumentos se vería en `ps`.

import Gio from "gi://Gio"
import GLib from "gi://GLib"
import { createState } from "ags"
import { saveJsonAsync } from "../almacenamiento/json"
import textos from "../../textos/ajustes/seguridad.json" with { type: "json" }

const FICHERO = `${GLib.get_user_config_dir()}/gigishell/virustotal-creds.json`
const FORMATO = /^[A-Za-z0-9]+$/
/** El archivo de prueba EICAR: VirusTotal lo conoce siempre. */
const CONOCIDO = "275a021bbfb6489e54d471899f7db9d1663fc695ec2fe2a2c4538aabf651fd0f"

const hayClave = () => GLib.file_test(FICHERO, GLib.FileTest.EXISTS)

export const [virustotalActivo, establecerActivo] = createState(hayClave())
export const [comprobandoClave, establecerComprobando] = createState(false)
/** Último fallo, ya redactado; vacío si no lo hay. */
export const [errorClave, establecerError] = createState("")

/** El usuario pudo poner o quitar el fichero a mano. */
export function sincronizarVirustotal(): void {
  establecerActivo(hayClave())
}

/** Código HTTP de una consulta con esa clave; 0 si no hubo respuesta. */
function probar(clave: string): Promise<number> {
  return new Promise((resolver) => {
    try {
      const curl = Gio.Subprocess.new(
        ["curl", "-q", "-s", "--proto", "=https", "--connect-timeout", "5", "--max-time", "20",
          "-o", "/dev/null", "-w", "%{http_code}", "-K", "-"],
        Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE,
      )
      const orden = `header = "x-apikey: ${clave}"\nurl = "https://www.virustotal.com/api/v3/files/${CONOCIDO}"\n`
      curl.communicate_utf8_async(orden, null, (_origen, resultado) => {
        try {
          const [, salida] = curl.communicate_utf8_finish(resultado)
          resolver(Number(salida) || 0)
        } catch {
          resolver(0)
        }
      })
    } catch {
      resolver(0)
    }
  })
}

/** Comprueba la clave y la guarda. `true` si quedó guardada. */
export async function guardarClave(escrita: string): Promise<boolean> {
  if (comprobandoClave.get()) return false
  const t = textos.virustotal.errores
  const clave = escrita.trim()
  if (!FORMATO.test(clave)) {
    establecerError(t.formato)
    return false
  }
  establecerError("")
  establecerComprobando(true)
  try {
    const codigo = await probar(clave)
    // 429: sin cupo ahora mismo, pero la clave vale.
    if (codigo !== 200 && codigo !== 429) {
      establecerError(codigo === 401 || codigo === 403 ? t.rechazada : t.red)
      return false
    }
    const guardada = await new Promise<boolean>((resolver) =>
      saveJsonAsync(FICHERO, { api_key: clave }, "virustotal-creds", 0o600, resolver))
    sincronizarVirustotal()
    if (!guardada) establecerError(t.guardar)
    return guardada
  } catch {
    establecerError(t.guardar)
    return false
  } finally {
    establecerComprobando(false)
  }
}

export function quitarClave(): void {
  GLib.unlink(FICHERO)
  establecerError("")
  sincronizarVirustotal()
}
