import { ejecutar } from "../../utilidades/ejecutar"
import { rutaScriptHypr } from "../../utilidades/rutaScriptHypr"
import { obtenerHyprland } from "../escritorios/controlador"
import { crearObservadorCapaRofi, esCapaRofi } from "./rofiEventos"

const observadorCapaRofi = crearObservadorCapaRofi(obtenerHyprland())

const control = () => rutaScriptHypr("rofi-control.sh")

export { esCapaRofi }

export const estaCapaRofiAbierta = observadorCapaRofi.estaAbierta
export const marcarCapaRofiCerrada = observadorCapaRofi.marcarCerrada
export const observarEventosCapaRofi = observadorCapaRofi.suscribir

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
