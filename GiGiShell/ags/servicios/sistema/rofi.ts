import GLib from "gi://GLib"
import { ejecutar } from "../../utilidades/ejecutar"

const control = () => `${GLib.get_home_dir()}/.config/hypr/scripts/rofi-control.sh`

export const esCapaRofi = (namespace: string) => namespace.trim().toLowerCase().startsWith("rofi")

export function estaAbiertoElLanzadorRofi(): Promise<boolean> {
  return ejecutar([control(), "abierto", "apps"]).then(() => true, () => false)
}

export function cerrarLanzadorRofi(): void {
  void ejecutar([control(), "cerrar", "apps"]).catch(() => {})
}

export function cerrarRofiActivo(): void {
  void ejecutar(["pkill", "-x", "rofi"]).catch(() => {})
}
