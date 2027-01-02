import { ejecutar } from "../../utilidades/ejecutar"
import { rutaScriptHypr } from "../../utilidades/rutaScriptHypr"

const control = () => rutaScriptHypr("rofi-control.sh")

export const esCapaRofi = (namespace: string) => namespace.trim().toLowerCase().startsWith("rofi")

export async function estaAbiertoElLanzadorRofi(): Promise<boolean> {
  try {
    await ejecutar([control(), "abierto", "apps"])
    return true
  } catch {
    return false
  }
}

export function cerrarLanzadorRofi(): void {
  try {
    void ejecutar([control(), "cerrar", "apps"]).catch(() => {})
  } catch (e) {
    console.error("[rofi] no se pudo cerrar el lanzador:", e)
  }
}

export function cerrarRofiActivo(): void {
  try {
    void ejecutar(["pkill", "-x", "rofi"]).catch(() => {})
  } catch (e) {
    console.error("[rofi] no se pudo cerrar Rofi:", e)
  }
}
