import { createState } from "ags"
import { recargarHyprland } from "../escritorios/ordenesHyprland"
import { DEFAULT_DEVICE_SETTINGS, normalizarDispositivos, type DeviceSettings } from "./configuracion"
import { aplicarCursor, aplicarEntrada } from "./hyprland"
import { guardarDispositivos, leerDispositivos } from "./persistencia"

export { DEFAULT_DEVICE_SETTINGS, VARIANTES_POR_DISTRIBUCION, varianteValida } from "./configuracion"
export type { DeviceSettings } from "./configuracion"

const [deviceSettings, fijarDispositivos] = createState<DeviceSettings>(leerDispositivos())
export { deviceSettings }

export function updateDeviceSettings(patch: Partial<DeviceSettings>, reload = false) {
  const anterior = deviceSettings.get()
  const siguiente = normalizarDispositivos({ ...anterior, ...patch })
  const campos = Object.keys(DEFAULT_DEVICE_SETTINGS) as (keyof DeviceSettings)[]
  if (campos.every((campo) => anterior[campo] === siguiente[campo])) return

  fijarDispositivos(siguiente)
  guardarDispositivos(siguiente)
  if (patch.tamanoCursor !== undefined || patch.temaCursor !== undefined) {
    aplicarCursor(siguiente.tamanoCursor, siguiente.temaCursor)
  }
  if (reload) void recargarHyprland().catch(() => {})
  else aplicarEntrada(patch, siguiente)
}

export function resetDeviceSettings() {
  const siguiente = { ...DEFAULT_DEVICE_SETTINGS }
  fijarDispositivos(siguiente)
  guardarDispositivos(siguiente)
  aplicarCursor(siguiente.tamanoCursor, siguiente.temaCursor)
  void recargarHyprland().catch(() => {})
}
