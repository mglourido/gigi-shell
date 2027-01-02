// Acciones sobre UNA ventana de Hyprland por su dirección, para la página
// "Abiertas" de Orion y su menú lateral. Todo va por `hyprctl dispatch` con la
// forma Lua (`hl.dsp.…`), que es la API de dispatch usada por esta configuración.
//
// Pantalla completa y maximizar van DIRIGIDOS a la ventana (`window=`) y enfocan
// DESPUÉS, igual que la barra (`BotonEscritorio`, `IndicadorJuegos`). Enfocar primero
// y actuar sobre la activa puede caer sobre otra ventana maximizada. Van con
// `action='toggle'` en TABLA: un dispatcher conmutable con argumento de cadena
// ignora la acción solicitada.

import { execAsync } from "ags/process"
import AstalHyprland from "gi://AstalHyprland"
import { idEscritorioEnfocado } from "../escritorios/escritorioEnfocado"

const hypr = AstalHyprland.get_default()

function normalizar(direccion: string): string {
  return direccion.startsWith("0x") ? direccion : `0x${direccion}`
}

function despachar(expr: string): Promise<string> {
  return execAsync(["hyprctl", "dispatch", expr])
}

/** Actúa y enfoca en un solo proceso. El lote también enfoca si la acción falla. */
function despacharYEnfocar(expr: string, dir: string): Promise<string> {
  return execAsync([
    "hyprctl",
    "--batch",
    `dispatch ${expr} ; dispatch hl.dsp.focus({window='address:${dir}'})`,
  ])
}

/** Enfoca la ventana (y con ello salta a su escritorio). */
export function enfocarVentana(direccion: string): Promise<unknown> {
  return despachar(`hl.dsp.focus({window='address:${normalizar(direccion)}'})`).catch(() => {})
}

/** Mueve la ventana al escritorio activo del monitor con foco y la enfoca. */
export function traerVentanaAqui(direccion: string): Promise<unknown> {
  const destino = idEscritorioEnfocado(hypr)
  if (destino === null) return enfocarVentana(direccion)
  const dir = normalizar(direccion)
  return despacharYEnfocar(`hl.dsp.window.move({workspace=${destino}, window='address:${dir}'})`, dir)
    .catch(() => {})
}

function alternarModo(direccion: string, modo: "fullscreen" | "maximized"): Promise<unknown> {
  const dir = normalizar(direccion)
  return despacharYEnfocar(`hl.dsp.window.fullscreen({mode='${modo}', action='toggle', window='address:${dir}'})`, dir)
    .catch(() => {})
}

/** Alterna la pantalla completa REAL (modo 2). */
export function alternarPantallaCompletaVentana(direccion: string): Promise<unknown> {
  return alternarModo(direccion, "fullscreen")
}

/** Alterna el maximizado (modo 1: ocupa el escritorio pero respeta la barra). */
export function alternarMaximizarVentana(direccion: string): Promise<unknown> {
  return alternarModo(direccion, "maximized")
}

/** Pide a la ventana que se cierre (como SUPER+C: la app puede preguntar antes). */
export function cerrarVentana(direccion: string): Promise<unknown> {
  return despachar(`hl.dsp.window.close({window='address:${normalizar(direccion)}'})`).catch(() => {})
}

/** Modo de pantalla completa actual de la ventana (0 nada, 1 maximizada, 2 completa). */
export function modoPantallaCompleta(direccion: string): number {
  const dir = direccion.replace(/^0x/, "")
  const c = hypr.get_clients().find((x: any) => String(x.address).replace(/^0x/, "") === dir)
  return Number(c?.fullscreen ?? 0)
}
