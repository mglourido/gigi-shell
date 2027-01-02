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

export function estaAbiertoElLanzadorRofi(): Promise<boolean> {
  return ejecutar([control(), "abierto", "apps"]).then(() => true, () => false)
}

export function cerrarLanzadorRofi(): void {
  void ejecutar([control(), "cerrar", "apps"]).catch(() => {})
}

export function cerrarRofiActivo(): void {
  void ejecutar(["pkill", "-x", "rofi"]).catch(() => {})
}
