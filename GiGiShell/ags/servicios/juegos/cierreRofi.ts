// Rofi se cierra al pasar a un juego si se abrió fuera de él.
// Hyprland no emite activewindow al cambiar de escritorio con Rofi encima,
// así que también se comprueba workspacev2.

import { cerrarRofiActivo, estaCapaRofiAbierta, marcarCapaRofiCerrada, observarEventosCapaRofi } from "../sistema/rofi"
import { clienteJuegoEnFoco, clientesJuego } from "./registro"

let iniciado = false
let abiertoEnJuego = false

/** ¿Hay algún juego registrado en el escritorio `id`? (dato de `workspacev2`: "id,nombre"). */
export function escritorioTieneJuego(datosWorkspaceV2: string): boolean {
  const id = Number.parseInt(datosWorkspaceV2.split(",")[0] ?? "", 10)
  if (!Number.isFinite(id)) return false
  return clientesJuego.get().some((c: any) => c.workspace?.id === id)
}

function cerrarRofi() {
  marcarCapaRofiCerrada()
  cerrarRofiActivo()
}

export function initCierreRofiJuego(): void {
  if (iniciado) return
  iniciado = true
  observarEventosCapaRofi((evento) => {
    if (evento.tipo === "abierta") {
      abiertoEnJuego = clienteJuegoEnFoco.get() !== null
    } else if (evento.tipo === "escritorio" && estaCapaRofiAbierta()
      && !abiertoEnJuego && escritorioTieneJuego(evento.datos)) {
      cerrarRofi()
    }
  })

  clienteJuegoEnFoco.subscribe(() => {
    // Sigue haciendo falta: un juego que se trae al frente solo sin cambiar de
    // escritorio sí pasa por aquí.
    if (!estaCapaRofiAbierta() || abiertoEnJuego || clienteJuegoEnFoco.get() === null) return
    cerrarRofi()
  })
}
