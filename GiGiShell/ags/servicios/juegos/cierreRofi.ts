// Rofi se cierra al pasar a un juego si se abrió fuera de él.
// Hyprland no emite activewindow al cambiar de escritorio con Rofi encima,
// así que también se comprueba workspacev2.

import AstalHyprland from "gi://AstalHyprland"
import { cerrarRofiActivo, esCapaRofi } from "../sistema/rofi"
import { clienteJuegoEnFoco, clientesJuego } from "./registro"

let iniciado = false
let rofiAbierto = false
let abiertoEnJuego = false

/** ¿Hay algún juego registrado en el escritorio `id`? (dato de `workspacev2`: "id,nombre"). */
export function escritorioTieneJuego(datosWorkspaceV2: string): boolean {
  const id = Number.parseInt(datosWorkspaceV2.split(",")[0] ?? "", 10)
  if (!Number.isFinite(id)) return false
  return clientesJuego.get().some((c: any) => c.workspace?.id === id)
}

function cerrarRofi() {
  rofiAbierto = false
  cerrarRofiActivo()
}

export function initCierreRofiJuego(): void {
  if (iniciado) return
  iniciado = true
  const hypr = AstalHyprland.get_default()

  hypr.connect("event", (_origen, nombre: string, datos: string) => {
    if (nombre === "openlayer" && esCapaRofi(datos)) {
      rofiAbierto = true
      abiertoEnJuego = clienteJuegoEnFoco.get() !== null
    } else if (nombre === "closelayer" && esCapaRofi(datos)) {
      rofiAbierto = false
    } else if (nombre === "workspacev2" && rofiAbierto && !abiertoEnJuego && escritorioTieneJuego(datos)) {
      cerrarRofi()
    }
  })

  clienteJuegoEnFoco.subscribe(() => {
    // Sigue haciendo falta: un juego que se trae al frente solo sin cambiar de
    // escritorio sí pasa por aquí.
    if (!rofiAbierto || abiertoEnJuego || clienteJuegoEnFoco.get() === null) return
    cerrarRofi()
  })
}
