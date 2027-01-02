// Acciones sobre UNA ventana de Hyprland por su dirección, para la página
// "Abiertas" de Orion y su menú lateral. Todo va por `hyprctl dispatch` con la
// forma Lua (`hl.dsp.…`): con el config en Lua la sintaxis legacy no existe, y
// ninguna de las dos falla por código de salida en la sesión equivocada.
//
// Pantalla completa y maximizar van DIRIGIDOS a la ventana (`window=`) y enfocan
// DESPUÉS, igual que la barra (`BotonEscritorio`, `IndicadorJuegos`). Enfocar primero
// y actuar sobre la activa fallaba con otra ventana maximizada en el escritorio:
// `misc.on_focus_under_fullscreen = 0` ignora ese focus y el toggle caía sobre la
// maximizada (issue #337). Y van con `action='toggle'` en TABLA, nunca con una cadena
// suelta: un dispatcher conmutable con argumento de cadena es un toggle silencioso
// que ignora lo que le pidas (ver hypr/CLAUDE.md, "El config es LUA").

import { execAsync } from "ags/process"
import { idEscritorioEnfocado } from "../escritorios/escritorioEnfocado"
import { obtenerHyprland } from "../escritorios/controlador"

const hypr = obtenerHyprland()

function normalizar(direccion: string): string {
  return direccion.startsWith("0x") ? direccion : `0x${direccion}`
}

function despachar(expr: string): Promise<string> {
  return execAsync(["hyprctl", "dispatch", expr])
}

/** Actuar y enfocar en UN solo proceso (`hyprctl --batch`) en vez de dos en fila.
 *  El lote parte por `;`, así que ninguna expresión puede llevar uno (aquí solo
 *  van números y direcciones hex). Diferencia asumida con el `.then` de antes: el
 *  lote ejecuta el foco aunque falle la acción, y eso solo enfoca la ventana
 *  pedida, lo mismo que hace `enfocarVentana`. */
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

/** Busca la app por clase y luego título (el app_name de una notificación es dato externo). */
export async function enfocarAplicacionPorNombre(nombreAplicacion: string): Promise<void> {
  const nombre = nombreAplicacion.toLowerCase().replace(/[^a-z0-9._-]/g, "")
  if (!nombre) return
  try {
    const salida = await despachar(`hl.dsp.focus({window='class:(?i)${nombre}'})`)
    if (salida.trim() === "ok") return
  } catch {
    // Igual que antes: si clase no encuentra o no puede enfocar, se prueba el título.
  }
  try { await despachar(`hl.dsp.focus({window='title:(?i)${nombre}'})`) } catch (_) {}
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
