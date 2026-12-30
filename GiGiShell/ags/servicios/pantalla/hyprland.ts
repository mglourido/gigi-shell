import { ejecutar } from "../../utilidades/ejecutar"
import { evaluarHyprland } from "../escritorios/ordenesHyprland"
import { buildMonitorSpecLua, type MonitorPref } from "./modes"

export interface MonitorActual {
  name: string
  description: string
  width: number
  height: number
  refreshRate: number
  scale: number
  x: number
  y: number
  vrr: boolean
  focused: boolean
  disabled: boolean
  mirrorOf: string
  transform: number
  availableModes: string[]
  currentFormat?: string
  colorManagementPreset?: string
  bitdepth?: number
}

function numero(valor: unknown, reserva: number): number {
  return typeof valor === "number" && Number.isFinite(valor) ? valor : reserva
}

function monitorActual(valor: unknown): MonitorActual | null {
  if (!valor || typeof valor !== "object") return null
  const m = valor as Record<string, unknown>
  if (typeof m.name !== "string" || !m.name.trim()) return null
  const width = numero(m.width, 0)
  const height = numero(m.height, 0)
  const refreshRate = numero(m.refreshRate, 0)
  const disabled = m.disabled === true
  // Un monitor desactivado puede anunciarse sin modo. Para los activos, un modo ilegible
  // no se expone a los controles que podrían guardarlo como una preferencia válida.
  if (!disabled && (width <= 0 || height <= 0 || refreshRate <= 0)) return null
  const scale = numero(m.scale, 1)
  return {
    name: m.name,
    description: typeof m.description === "string" ? m.description : "",
    width, height, refreshRate, scale: scale > 0 ? scale : 1,
    x: numero(m.x, 0), y: numero(m.y, 0),
    vrr: m.vrr === true, focused: m.focused === true, disabled,
    mirrorOf: typeof m.mirrorOf === "string" ? m.mirrorOf : "none",
    transform: numero(m.transform, 0),
    availableModes: Array.isArray(m.availableModes)
      ? m.availableModes.filter((modo): modo is string => typeof modo === "string") : [],
    currentFormat: typeof m.currentFormat === "string" ? m.currentFormat : undefined,
    colorManagementPreset: typeof m.colorManagementPreset === "string" ? m.colorManagementPreset : undefined,
    bitdepth: typeof m.bitdepth === "number" ? m.bitdepth : undefined,
  }
}

export async function leerMonitoresDelCompositor(): Promise<MonitorActual[] | null> {
  try {
    const bruto: unknown = JSON.parse(await ejecutar(["hyprctl", "monitors", "all", "-j"]))
    if (!Array.isArray(bruto)) return null
    const monitores = bruto.map(monitorActual).filter((m): m is MonitorActual => m !== null)
    return bruto.length > 0 && monitores.length === 0 ? null : monitores
  } catch {
    // Un comando ausente o incompatible no equivale a desconectar los monitores.
    return null
  }
}

export function aplicarMonitor(name: string, position: string, pref: MonitorPref) {
  return evaluarHyprland(`hl.monitor(${buildMonitorSpecLua({ name, position, pref })})`)
}

export function configurarVrr(modo: number) {
  return evaluarHyprland(`hl.config({ misc = { vrr = ${modo} } })`)
}

export function configurarTearing(activo: boolean) {
  return evaluarHyprland(`hl.config({ general = { allow_tearing = ${activo} } })`)
}
