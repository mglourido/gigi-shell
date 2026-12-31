import GLib from "gi://GLib"
import { ejecutar } from "../../utilidades/ejecutar"

export function activarHistorialPortapapeles(activo: boolean) {
  const ruta = `${GLib.get_home_dir()}/.config/hypr/scripts/clipboard-history.sh`
  void ejecutar([ruta, activo ? "start" : "stop"]).catch(() => {})
}

export function limpiarPortapapeles() {
  const ruta = `${GLib.get_home_dir()}/.config/hypr/scripts/limpiar-portapapeles.sh`
  void ejecutar([ruta, "limpiar"]).catch(error => console.error("[portapapeles] No se pudo limpiar:", error))
}
