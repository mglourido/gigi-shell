// Adaptador para el control de volumen que PipeWire expone mediante wpctl.
import { execAsync } from "ags/process"

/** Escribe el tramo amplificado de volumen, que AstalWp recortaría a 150 %. */
export function fijarVolumenConWpctl(id: number, valor: number): Promise<string> {
  return execAsync(["wpctl", "set-volume", String(id), valor.toFixed(2)])
}
