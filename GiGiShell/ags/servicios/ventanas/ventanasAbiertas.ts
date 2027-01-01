import AstalHyprland from "gi://AstalHyprland"
import { algunaVentanaCoincide } from "./coincidenciaClases"

export function hayVentanaDeAlgunaClase(clases: readonly string[]): boolean {
  if (clases.length === 0) return false
  try {
    return algunaVentanaCoincide(AstalHyprland.get_default().get_clients?.() ?? [], clases)
  } catch {
    return false
  }
}
