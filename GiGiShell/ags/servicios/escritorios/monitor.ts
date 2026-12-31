import type { Gdk } from "ags/gtk4"
import { obtenerHyprland } from "./controlador"

/** El conector suele estar disponible. La posición lógica cubre las salidas sin conector. */
export function resolverMonitorHyprland(monitorGdk: Gdk.Monitor, hyprland = obtenerHyprland()) {
  const conector = monitorGdk.get_connector()
  if (conector) {
    const monitor = hyprland.get_monitor_by_name(conector)
    if (monitor) return monitor
  }
  const { x, y } = monitorGdk.get_geometry()
  return hyprland.get_monitors().find((monitor) => monitor.x === x && monitor.y === y)
}
