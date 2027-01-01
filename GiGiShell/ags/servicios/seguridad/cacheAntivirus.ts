// servicios/seguridad/cacheAntivirus.ts
//
// Botón «Borrar caché del escáner» de Ajustes > Seguridad > Antivirus: deja el escáner de
// Descargas de gigishell-eventd como recién instalado, así que el siguiente barrido vuelve a
// analizar toda la carpeta. El trabajo lo hace hypr/scripts/borrar-cache-antivirus.sh (parar el
// daemon, borrar, relanzarlo; el orden y el porqué están allí); aquí solo se lanza, se bloquea el
// botón mientras dura y se notifica el resultado con la misma identidad que las firmas.
import Gio from "gi://Gio"
import { createState } from "ags"
import { notificarAntivirus } from "./clamav"
import { rutaScriptHypr } from "../../utilidades/rutaScriptHypr"

const SCRIPT = rutaScriptHypr("borrar-cache-antivirus.sh")

export const [cacheAntivirusOcupado, _setCacheAntivirusOcupado] = createState(false)

export function borrarCacheAntivirus(): void {
  if (cacheAntivirusOcupado.get()) return
  const fallo = "No se pudo borrar la caché del antivirus."
  let proc: Gio.Subprocess
  try {
    // Gio.Subprocess y no execAsync: ese lanza SÍNCRONO si el script falta (ver ags/CLAUDE.md).
    proc = Gio.Subprocess.new([SCRIPT], Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_PIPE)
  } catch (e) {
    console.error("[antivirus] no se pudo lanzar el borrado de caché:", e)
    notificarAntivirus("critical", fallo)
    return
  }
  _setCacheAntivirusOcupado(true)
  proc.communicate_utf8_async(null, null, (p, res) => {
    _setCacheAntivirusOcupado(false)
    let ok = false
    let err = ""
    try {
      const [, , stderr] = (p as Gio.Subprocess).communicate_utf8_finish(res)
      ok = (p as Gio.Subprocess).get_successful()
      err = (stderr ?? "").trim().split("\n").slice(-2).join(" ")
    } catch (e) {
      console.error("[antivirus] no se pudo leer el resultado del borrado de caché:", e)
    }
    if (ok) {
      notificarAntivirus("normal", "Caché del antivirus borrada. El escáner volverá a analizar toda la carpeta Descargas.")
    } else {
      console.error("[antivirus] el borrado de caché falló:", err)
      notificarAntivirus("critical", err ? `${fallo} ${err}` : fallo)
    }
  })
}
