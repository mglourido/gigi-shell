import type { Gdk } from "ags/gtk4"
import { obtenerHyprland } from "./controlador"

// El conector no cambia mientras viva la salida, y esto se resuelve en cada evento de Hyprland:
// se guarda para no cruzar GI cada vez. El WeakMap no retiene la salida al desconectarla.
const conectores = new WeakMap<Gdk.Monitor, string>()

function conectorDe(monitorGdk: Gdk.Monitor): string {
  let conector = conectores.get(monitorGdk)
  if (conector === undefined) {
    conector = monitorGdk.get_connector() ?? ""
    conectores.set(monitorGdk, conector)
  }
  return conector
}

/** El conector suele estar disponible. La posición lógica cubre las salidas sin conector. */
export function resolverMonitorHyprland(monitorGdk: Gdk.Monitor, hyprland = obtenerHyprland()) {
  const conector = conectorDe(monitorGdk)
  if (conector) {
    const monitor = hyprland.get_monitor_by_name(conector)
    if (monitor) return monitor
  }
  const { x, y } = monitorGdk.get_geometry()
  return hyprland.get_monitors().find((monitor) => monitor.x === x && monitor.y === y)
}

/** Nombre de la salida enfocada, para vistas que no necesitan resolver un Gdk.Monitor. */
export function nombreMonitorEnfocado(): string {
  try { return obtenerHyprland().get_focused_monitor()?.name ?? "" } catch (_) { return "" }
}
