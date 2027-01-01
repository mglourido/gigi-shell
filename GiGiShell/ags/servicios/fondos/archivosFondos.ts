import Gio from "gi://Gio"
import GLib from "gi://GLib"
import { rutaConfig } from "../almacenamiento/json.ts"

export const CONFIG_PATH = rutaConfig("wallpapers.json")
export const ESTADO_PATH = rutaConfig("wallpaper.json")

// Cada JSON tiene un monitor para toda la sesión. Cada consumidor agrupa los avisos a su ritmo.
const archivos = new Map<string, { monitor: Gio.FileMonitor; oyentes: Set<() => void> }>()

export function observarArchivoFondo(ruta: string, esperaMs: number, alCambiar: () => void) {
  let archivo = archivos.get(ruta)
  if (!archivo) {
    try {
      const monitor = Gio.File.new_for_path(ruta).monitor_file(Gio.FileMonitorFlags.NONE, null)
      const oyentes = new Set<() => void>()
      monitor.connect("changed", () => { for (const oyente of oyentes) oyente() })
      archivo = { monitor, oyentes }
      archivos.set(ruta, archivo)
    } catch (error) {
      console.warn("[fondos] No se pudo vigilar", ruta, error)
      return
    }
  }

  let rebote = 0
  archivo.oyentes.add(() => {
    if (rebote) GLib.source_remove(rebote)
    rebote = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, esperaMs, () => {
      rebote = 0
      alCambiar()
      return GLib.SOURCE_REMOVE
    })
  })
}
