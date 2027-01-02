// servicios/energia/gamemode.ts
//
// El proceso hijo mantiene el registro de GameMode: su vida define el estado y
// morir lo libera. La limpieza distingue su argv0 para no afectar otros clientes.
// Interacción con TLP/ahorro y motivos del ciclo de vida:
// docs/hyprland-modulos/energia/tlp.md.

import GLib from "gi://GLib"
import Gio from "gi://Gio"
import { createState } from "ags"
import { fijarModoGaming, forcePowerSave } from "./powerState"
import { cuandoTlpEnAc } from "./tlpPerfil"

const ARGV0 = "gigishell-gamemode"

/** ¿Está instalado el paquete `gamemode`? Sin él la UI oculta el botón. */
export const gamemodeAvailable = GLib.find_program_in_path("gamemoded") !== null

export const [gamemodeActive, setGamemodeActive] = createState(false)

let proc: Gio.Subprocess | null = null
/** Hijo al que hemos pedido salir: distingue "lo he apagado yo" de "se ha muerto solo",
 *  que es lo único que merece aviso. */
let parando: Gio.Subprocess | null = null
/** El usuario quiere el modo gaming. Cubre la espera a TLP, cuando aún no hay hijo. */
let pedido = false
/** Descarta la espera de una activación anterior ya cancelada. */
let intento = 0

function notify(urgency: string, body: string): void {
  try {
    Gio.Subprocess.new(
      ["notify-send", "-a", "Juegos", "-u", urgency, "-h", "string:x-gigishell-source:system",
       "-h", "string:x-gigishell-event:juegos.modo-juego", "Modo juego", body],
      Gio.SubprocessFlags.NONE,
    )
  } catch (e) {
    console.error("[gamemode] notify falló:", e)
  }
}

function apagado(): void {
  pedido = false
  setGamemodeActive(false)
  fijarModoGaming(false)
}

function registrar(): void {
  try {
    // STDERR_PIPE + communicate_utf8_async: el callback se dispara al SALIR el
    // hijo y trae su stderr, así que el mismo camino sirve para (a) enterarnos de
    // que GameMode ya no está y (b) poder decir por qué si el arranque falla.
    proc = Gio.Subprocess.new(
      ["bash", "-c", `exec -a ${ARGV0} gamemoded -r`],
      Gio.SubprocessFlags.STDERR_PIPE,
    )
  } catch (e) {
    console.error("[gamemode] no se pudo lanzar gamemoded -r:", e)
    notify("critical", "No se pudo activar GameMode.")
    apagado()
    return
  }

  const child = proc
  child.communicate_utf8_async(null, null, (p, res) => {
    let err = ""
    try {
      const [, , stderr] = (p as Gio.Subprocess).communicate_utf8_finish(res)
      err = (stderr ?? "").trim()
    } catch (e) {
      console.error("[gamemode] fin del hijo, sin poder leer stderr:", e)
    }
    if (proc !== child) return   // ya lo habíamos reemplazado; nada que hacer
    proc = null
    if (parando === child) {
      parando = null
      // Si entretanto se ha vuelto a pedir, el registro nuevo está por llegar.
      if (!pedido) apagado()
      return
    }
    // Muerte inesperada: el demonio ya ha devuelto el sistema a la normalidad, así
    // que el estado de la UI (apagado) es correcto — pero el usuario había pedido
    // lo contrario y tiene que enterarse.
    console.error("[gamemode] el registro terminó solo:", err)
    apagado()
    notify("critical", err ? `GameMode se ha desactivado: ${err}` : "GameMode se ha desactivado solo.")
  })
}

function start(): void {
  if (pedido) return
  pedido = true
  const mio = ++intento
  setGamemodeActive(true)
  fijarModoGaming(true)
  cuandoTlpEnAc().then(() => {
    if (pedido && mio === intento) registrar()
  }).catch((e) => console.error("[gamemode] no se pudo activar:", e))
}

function stop(): void {
  if (!pedido) return
  pedido = false
  if (!proc || proc === parando) {   // aún esperando a TLP: no hay registro que soltar
    if (!proc) apagado()
    return
  }
  parando = proc
  try {
    proc.send_signal(15)   // SIGTERM; el demonio libera al morir el cliente
  } catch (e) {
    console.error("[gamemode] no se pudo parar el registro:", e)
  }
  // El estado lo apaga el callback de salida, que es quien sabe de verdad que el
  // registro se ha soltado.
}

/** Devuelve el estado PEDIDO, no el vigente: apagar solo se consuma cuando el hijo
 *  muere (unos ms después), así que leer `gamemodeActive` aquí aún diría "on". */
export function toggleGamemode(): boolean {
  if (!gamemodeAvailable) return false
  if (pedido) { stop(); return false }
  start()
  return pedido
}

// Pedir el ahorro a mano manda sobre el modo gaming.
forcePowerSave.subscribe(() => { if (forcePowerSave.get()) stop() })

/**
 * Mata registros huérfanos de un AGS anterior. Los pid no valen como guarda aquí
 * (el hijo no escribe estado en disco), pero el argv0 propio hace la búsqueda
 * inequívoca: `gigishell-gamemode` solo lo pone este módulo.
 */
export function initGamemode(): void {
  if (!gamemodeAvailable) return
  try {
    Gio.Subprocess.new(["pkill", "-f", `^${ARGV0} `], Gio.SubprocessFlags.NONE)
  } catch (e) {
    console.error("[gamemode] limpieza inicial fallida:", e)
  }
}
