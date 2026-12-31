import GLib from "gi://GLib"
import { leerObjetoOApartar } from "../../utilidades/apartarRoto"
import { normalizarDispositivos, type DeviceSettings } from "./configuracion"

// Contrato de gigishell/dispositivos.lua. Se guarda antes de aplicar cambios en Hyprland.
const RUTA = `${GLib.get_user_config_dir()}/gigishell/devices.json`

export function leerDispositivos(): DeviceSettings {
  return normalizarDispositivos(leerObjetoOApartar(RUTA) ?? {})
}

export function guardarDispositivos(ajustes: DeviceSettings) {
  try {
    const disco = leerObjetoOApartar(RUTA)
    if (!disco) return
    GLib.mkdir_with_parents(GLib.path_get_dirname(RUTA), 0o755)
    GLib.file_set_contents(RUTA, JSON.stringify({ ...disco, ...ajustes }, null, 2))
  } catch (error) {
    console.error("[devices] No se pudo guardar:", error)
  }
}
