import GLib from "gi://GLib"
import Gio from "gi://Gio"
import { ejecutar } from "../../utilidades/ejecutar"
import { rutaScriptHypr } from "../../utilidades/rutaScriptHypr"
import { prioridadNormal } from "../../utilidades/prioridadNormal"

type Monitor = "screencast" | "updates"
const scriptDe = (monitor: Monitor) => rutaScriptHypr(`${monitor}-monitor.sh`)
const parar = (monitor: Monitor) => ejecutar(["pkill", "-f", `${monitor}-monitor.sh`]).catch(() => {})

function activar(monitor: Monitor, activo: boolean) {
  if (activo) {
    void ejecutar(prioridadNormal([scriptDe(monitor)])).catch(() => {})
    return
  }
  void parar(monitor)
  try { Gio.File.new_for_path(`${GLib.get_user_config_dir()}/gigishell/${monitor}.json`).delete(null) }
  catch (_) {}
}

export const activarMonitorCaptura = (activo: boolean) => activar("screencast", activo)
export const activarMonitorActualizaciones = (activo: boolean) => activar("updates", activo)

/** El script lee la lista una sola vez. Pararlo aparte evita que pkill mate su propio shell. */
export function reiniciarMonitorActualizaciones() {
  void parar("updates").finally(() => ejecutar(prioridadNormal([scriptDe("updates")])).catch(() => {}))
}

export function actualizarMonitorRam(sigueActivo: () => boolean) {
  const script = rutaScriptHypr("ram-monitor.sh")
  // El patrón no casa con su propio comando. Se relanza separado de los pipes de AGS.
  void ejecutar(["pkill", "-f", "hypr/scripts/ram-monitor[.]sh"]).catch(() => {}).then(() => {
    if (!sigueActivo()) return
    void ejecutar(prioridadNormal(["setsid", "-f", "sh", "-c", 'exec "$0" </dev/null >/dev/null 2>&1', script])).catch(() => {})
  })
}
