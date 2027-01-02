// Reprograma un único temporizador según el próximo cambio de franja relevante.
// `wallpaper-select.py` decide el fondo y el límite; este módulo lo aplica y se
// rearma al cambiar la configuración, el fondo o el estado de suspensión. Diseño
// y fallos tolerados: docs/hyprland-modulos/fondos/README.md.

import GLib from "gi://GLib"
import { execAsync } from "ags/process"
import { alReanudar } from "../sistema/reanudacion.ts"
import { observarArchivoFondo, CONFIG_PATH, ESTADO_PATH } from "./archivosFondos.ts"
import { reevaluar } from "./wallpaperConfig.ts"
import { rutaScriptHypr } from "../../utilidades/rutaScriptHypr"

const SELECT_PY    = rutaScriptHypr("wallpaper-select.py")

/** Colchón para no despertar en el filo del límite y leer todavía la franja vieja. */
const MARGEN_S = 2

let temporizador = 0
/** Turno de `rearmar`: solo la última llamada puede armar. */
let turno = 0
let arrancado = false

function cancelar() {
  if (temporizador !== 0) {
    GLib.source_remove(temporizador)
    temporizador = 0
  }
}

/**
 * Segundos hasta el próximo límite que afecta al fondo actual, según el motor.
 * `null` = no hay ninguno (no hay franjas, o las que hay no le incumben), y
 * entonces no se arma nada: solo un cambio de config o de fondo puede volver a
 * darle trabajo a esto.
 */
async function segundosHastaElProximoLimite(): Promise<number | null> {
  try {
    const salida = await execAsync(["python3", SELECT_PY, "next-change"])
    const s = Number(String(salida).trim())
    return Number.isFinite(s) && s > 0 ? s : null
  } catch (_) {
    // Sin límites el script sale con 1: no es un error, es "no hay nada que
    // programar". Se trata igual.
    return null
  }
}

async function rearmar() {
  cancelar()
  const miTurno = ++turno
  const restante = await segundosHastaElProximoLimite()
  // Aplicar un grupo toca los dos ficheros a la vez: sin el turno, dos consultas en vuelo armaban
  // dos temporizadores y el primero quedaba sin poder cancelarse.
  if (restante === null || miTurno !== turno) return
  temporizador = GLib.timeout_add_seconds(
    GLib.PRIORITY_DEFAULT_IDLE, restante + MARGEN_S, () => {
      temporizador = 0
      void ciclo()
      return GLib.SOURCE_REMOVE
    })
}

async function ciclo() {
  // `--auto` es idempotente y no imprime —ni aplica— nada si el fondo que toca ya
  // es el que está puesto, así que reevaluar de más (al volver de una suspensión,
  // al editar la config) no produce ni un parpadeo.
  try { await reevaluar() } catch (_) { /* fail-open */ }
  await rearmar()
}

/**
 * Rearma al volver de una suspensión. Es lo que sustituye al troceo del
 * temporizador — ver el aviso de la cabecera.
 *
 * La suscripción a `PrepareForSleep` nació aquí y hoy vive en
 * `servicios/sistema/reanudacion.ts`, compartida con el tic del reloj y el
 * planificador de alarmas: los tres necesitan lo mismo (recalcular contra el reloj
 * de pared en cuanto CLOCK_MONOTONIC se ha quedado atrás) y una sola suscripción
 * al bus de sistema los sirve a todos. El fallo blando —sin logind, no hay señal y
 * el fondo se corrige en el siguiente límite— sigue siendo el de siempre, ahora
 * dentro del servicio.
 */
function vigilarSuspension() {
  alReanudar(() => void ciclo())
}

/**
 * Arranca el planificador. Idempotente.
 *
 * Va con el resto de `init*` de fondo (el `setTimeout` de 4 s de `app.ts`): no se
 * ve, y no siembra de eventos —lee la hora del reloj de pared, que no depende de
 * cuándo se le pregunte—. El fondo del arranque ya lo puso `wallpaper.sh` desde
 * `gigishell/autostart.lua`, así que estos segundos no dejan la pantalla sin nada.
 */
export function initPlanificadorFondos() {
  if (arrancado) return
  arrancado = true

  void ciclo()

  // Editar franjas o tramos cambia cuándo es el próximo límite; cambiar el fondo
  // puesto cambia CUÁLES son los límites que cuentan. En los dos casos basta con
  // rearmar: no hay que reevaluar, porque el fondo que hay es el que se acaba de
  // decidir (o el que el usuario acaba de elegir a mano).
  observarArchivoFondo(CONFIG_PATH, 500, () => void rearmar())
  observarArchivoFondo(ESTADO_PATH, 500, () => void rearmar())
  vigilarSuspension()
}
