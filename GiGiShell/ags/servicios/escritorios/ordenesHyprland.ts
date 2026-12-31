import { ejecutar } from "../../utilidades/ejecutar"

export function recargarHyprland() {
  return ejecutar(["hyprctl", "reload"])
}

export function evaluarHyprland(lua: string) {
  return ejecutar(["hyprctl", "eval", lua])
}

export function restablecerSubmapaHyprland() {
  return ejecutar(["hyprctl", "dispatch", "hl.dsp.submap('reset')"])
}
