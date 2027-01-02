// Acciones sobre UNA ventana de Hyprland por su dirección, compartidas por Orion,
// la barra y las notificaciones. Todo va por `hyprctl dispatch` con la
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
import AstalHyprland from "gi://AstalHyprland"
import { PANTALLA_COMPLETA_REAL } from "../juegos/deteccion"
import { idEscritorioEnfocado } from "../escritorios/escritorioEnfocado"
import { enfocarEscritorio } from "../escritorios/operaciones"

const hypr = AstalHyprland.get_default()

function normalizar(direccion: string): string {
  return direccion.startsWith("0x") ? direccion : `0x${direccion}`
}

/** execAsync puede lanzar de forma síncrona si no encuentra el binario. Mantén
 * las acciones con la misma interfaz asíncrona tanto si el comando arranca como si no. */
function ejecutarHyprctl(argumentos: string[]): Promise<string> {
  try { return execAsync(argumentos) } catch (error) { return Promise.reject(error) }
}

function despachar(expr: string): Promise<string> {
  return ejecutarHyprctl(["hyprctl", "dispatch", expr])
}

/** Actuar y enfocar en UN solo proceso (`hyprctl --batch`) en vez de dos en fila.
 *  El lote parte por `;`, así que ninguna expresión puede llevar uno (aquí solo
 *  van números y direcciones hex). Diferencia asumida con el `.then` de antes: el
 *  lote ejecuta el foco aunque falle la acción, y eso solo enfoca la ventana
 *  pedida, lo mismo que hace `enfocarVentana`. */
function despacharYEnfocar(expr: string, dir: string): Promise<string> {
  return ejecutarHyprctl([
    "hyprctl",
    "--batch",
    `dispatch ${expr} ; dispatch hl.dsp.focus({window='address:${dir}'})`,
  ])
}

/** Avisa a Hyprland de que el próximo aviso urgente viene de un menú de bandeja.
 * El foco de esa ventana lo resuelve `traer-steam.lua`; aquí solo se abre el plazo. */
export function marcarPedidoDeEnfoqueBandeja(): Promise<unknown> {
  return ejecutarHyprctl(["hyprctl", "eval", "GiGiShell.traer_pedido_bandeja()"]).catch(() => {})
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

/** Enfoca una ventana de una aplicación, probando su clase y después su título.
 * El nombre llega desde `app_name` de una notificación; se filtra aquí antes de
 * incorporarlo a una expresión Lua para que la UI no construya órdenes de shell. */
export async function enfocarVentanaDeAplicacion(nombreAplicacion: string): Promise<void> {
  const nombre = nombreAplicacion.toLowerCase().replace(/[^a-z0-9._-]/g, "").replaceAll(".", "\\\\.")
  if (!nombre) return

  try {
    const salida = await despachar(`hl.dsp.focus({window='class:(?i)${nombre}'})`)
    if (salida.trim() === "ok") return
  } catch (_) {
    // El fallback por título cubre una clase sin coincidencia y errores de foco.
  }

  try {
    await despachar(`hl.dsp.focus({window='title:(?i)${nombre}'})`)
  } catch (_) {}
}

/** Alterna el modo de una ventana tras activar el escritorio que la contiene.
 * Activar el escritorio primero importa para los especiales, donde el foco por
 * id puede responder `ok` sin abrir la ventana. */
export async function alternarModoVentanaEnEscritorio(
  direccion: string,
  modo: "fullscreen" | "maximized",
  idEscritorio: number,
  nombreEscritorio: string,
): Promise<void> {
  const dir = normalizar(direccion)
  try {
    await enfocarEscritorio(idEscritorio, nombreEscritorio)
    await despachar(`hl.dsp.window.fullscreen({mode='${modo}', action='toggle', window='address:${dir}'})`)
    await despachar(`hl.dsp.focus({window='address:${dir}'})`)
  } catch (_) {}
}

/** Enfoca un juego y, si se pide, lo pone en pantalla completa real.
 * El toggle solo se ejecuta cuando el modo actual es menor que 2: maximizado
 * (modo 1) y pantalla completa (modo 2) no son el mismo estado en Hyprland. */
export async function enfocarJuego(direccion: string, activarPantallaCompleta: boolean): Promise<void> {
  const dir = normalizar(direccion)
  try {
    await despachar(`hl.dsp.focus({window='address:${dir}'})`)
    const cliente = hypr.get_clients().find((c: any) => normalizar(String(c.address ?? "")) === dir)
    if (!activarPantallaCompleta || !cliente
      || Number(cliente.fullscreen ?? 0) >= PANTALLA_COMPLETA_REAL) return
    await despachar(`hl.dsp.window.fullscreen({mode='fullscreen', action='toggle', window='address:${dir}'})`)
    await despachar(`hl.dsp.focus({window='address:${dir}'})`)
  } catch (_) {}
}

/** Modo de pantalla completa actual de la ventana (0 nada, 1 maximizada, 2 completa). */
export function modoPantallaCompleta(direccion: string): number {
  const dir = direccion.replace(/^0x/, "")
  const c = hypr.get_clients().find((x: any) => String(x.address).replace(/^0x/, "") === dir)
  return Number(c?.fullscreen ?? 0)
}
