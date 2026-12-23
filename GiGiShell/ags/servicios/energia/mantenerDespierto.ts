// Mantiene el equipo despierto durante el plazo solicitado. El JSON usa el
// contrato que consume hypr/scripts/idle-action.sh y no es persistencia de UI.

import GLib from "gi://GLib"
import Gio from "gi://Gio"
import { createState } from "ags"
import { reiniciarHypridle } from "../pantalla/reinicioHypridle"
import { alReanudar } from "../sistema/reanudacion"
import { fijarInhibidorApagado } from "./inhibidorApagado"
import { interpretarMinutos, normalizarTextoMinutos } from "./tiempoMantenerDespierto"

const RUTA_ESTADO = `${GLib.get_user_config_dir()}/gigishell/wakeup.json`
/** AJUSTES del Wake up, que NO es lo mismo que su estado. `wakeup.json` es estado vivo con
 *  guarda de pid y se reescribe a `active:false` en cada arranque (`inicializarMantenerDespierto`),
 *  así que guardar ahí una preferencia sería guardarla en un fichero que se borra solo.
 *  Y tampoco puede ir en `preferences.json` ni en `power-save/config.json`: los dos se
 *  reescriben ENTEROS por su propio escritor único, y un segundo escritor sobre el mismo
 *  JSON se pisa (es la misma razón por la que la suspensión falsa tiene fichero propio en
 *  vez de colarse en `runtime-state.json`). De ahí este tercer fichero, minúsculo y con un
 *  solo escritor: este módulo. */
const RUTA_OPCIONES = `${GLib.get_user_config_dir()}/gigishell/wakeup-opciones.json`
const instanteActual = () => Math.floor(Date.now() / 1000)

export const [mantenerDespiertoActivo, establecerMantenerDespiertoActivo] = createState(false)
export const [mantenerPantallaActiva, establecerMantenerPantallaActiva] = createState(false)
/** «Bloquear apagado»: con el Wake up activo, logind rechaza apagar, reiniciar, suspender e
 *  hibernar. Es por sesión, como el resto del Wake up: un bloqueo así no debe reaparecer solo. */
export const [bloquearApagado, establecerBloquearApagado] = createState(false)
export const [minutosMantenerDespierto, establecerMinutosMantenerDespierto] = createState("")
/** Segundos restantes, o null cuando no existe límite. */
export const [tiempoRestanteMantenerDespierto, establecerTiempoRestanteMantenerDespierto] =
  createState<number | null>(null)

/**
 * «Al vencer la inactividad, entrar en suspensión falsa».
 *
 * Hoy el Wake up solo VETA: cuando hypridle quiere suspender, `idle-action.sh` se traga la
 * acción y no pasa nada — el equipo se queda encendido, con la pantalla apagada por el
 * listener de DPMS y nada más. Con esta opción, ese mismo momento se aprovecha para ENTRAR
 * en suspensión falsa: el escritorio queda apagado de cara al usuario y el Wake up sigue
 * cumpliendo su promesa, porque la suspensión falsa no detiene el kernel y la descarga, la
 * compilación o la sesión SSH siguen vivas.
 *
 * Quien decide es AGS, no bash: el script sigue vetando el `systemctl suspend` exactamente
 * igual y no aprende ninguna regla nueva (ver el puente en `wakeUpSuspensionFalsa.ts`).
 *
 * Es un AJUSTE, no estado de sesión, y por eso se persiste: el Wake up se apaga en cada
 * arranque a propósito, pero «cómo quiero que se comporte cuando lo encienda» no debería
 * haber que recordárselo cada vez.
 */
export const [suspensionFalsaAlVencer, establecerSuspensionFalsaAlVencer] =
  createState(leerOpcionSuspensionFalsaAlVencer())

let instanteLimite: number | null = null
let temporizador: number | null = null

/** Lectura tolerante del ajuste: cualquier problema degrada a `false`, que es el
 *  comportamiento de siempre (vetar y nada más). Un fichero corrupto no puede acabar
 *  metiendo al usuario en una suspensión falsa que no pidió. */
function leerOpcionSuspensionFalsaAlVencer(): boolean {
  try {
    const [ok, contenido] = GLib.file_get_contents(RUTA_OPCIONES)
    if (!ok) return false
    const datos = JSON.parse(new TextDecoder().decode(contenido))
    return datos?.suspensionFalsaAlVencer === true
  } catch (_) {
    return false
  }
}

function guardarOpciones() {
  try {
    const directorio = GLib.path_get_dirname(RUTA_OPCIONES)
    if (!GLib.file_test(directorio, GLib.FileTest.EXISTS)) {
      GLib.mkdir_with_parents(directorio, 0o755)
    }
    GLib.file_set_contents(RUTA_OPCIONES, JSON.stringify({
      suspensionFalsaAlVencer: suspensionFalsaAlVencer.get(),
    }))
  } catch (error) {
    console.error("[mantener-despierto] no se pudieron guardar las opciones:", error)
  }
}

function obtenerPidPropio(): number {
  try {
    return new Gio.Credentials().get_unix_pid()
  } catch (error) {
    console.error("[mantener-despierto] no se pudo obtener el pid:", error)
    return 0
  }
}

function escribirEstado(activo: boolean) {
  try {
    const directorio = GLib.path_get_dirname(RUTA_ESTADO)
    if (!GLib.file_test(directorio, GLib.FileTest.EXISTS)) {
      GLib.mkdir_with_parents(directorio, 0o755)
    }
    GLib.file_set_contents(RUTA_ESTADO, JSON.stringify({
      active: activo,
      until: activo ? instanteLimite : null,
      screen: mantenerPantallaActiva.get(),
      pid: obtenerPidPropio(),
    }))
  } catch (error) {
    console.error("[mantener-despierto] no se pudo escribir el estado:", error)
  }
}

/**
 * Avisa de que el plazo se ha agotado. Solo se emite en la CADUCIDAD, nunca cuando el usuario
 * apaga la función a mano: ahí ya sabe lo que ha hecho y el aviso sobra. Va con identidad
 * (`x-gigishell-event`) para que sea configurable desde Ajustes > Notificaciones > Sistema.
 */
function notificarFin() {
  try {
    Gio.Subprocess.new(
      ["notify-send", "-a", "Energía", "-h", "string:x-gigishell-source:system",
       "-h", "string:x-gigishell-event:energia.wake-up-fin",
       "Wake up", "Se acabó el plazo: el equipo vuelve a suspenderse con normalidad."],
      Gio.SubprocessFlags.NONE,
    )
  } catch (error) {
    console.error("[mantener-despierto] no se pudo notificar el fin:", error)
  }
}

/** El bloqueo existe solo con las dos cosas puestas: el Wake up y su opción. */
function sincronizarBloqueoApagado() {
  fijarInhibidorApagado(mantenerDespiertoActivo.get() && bloquearApagado.get(), () => {
    establecerBloquearApagado(false)
    try {
      Gio.Subprocess.new(
        ["notify-send", "-a", "Energía", "-h", "string:x-gigishell-source:system",
          "-h", "string:x-gigishell-event:energia.apagado-bloqueado",
          "Wake up", "No se pudo bloquear el apagado: el equipo se puede apagar con normalidad."],
        Gio.SubprocessFlags.NONE,
      )
    } catch (error) {
      console.error("[mantener-despierto] no se pudo notificar el fallo del bloqueo:", error)
    }
  })
}

function detenerTemporizador() {
  if (temporizador === null) return
  try { GLib.source_remove(temporizador) } catch (_) {}
  temporizador = null
}

/**
 * El tick de la cuenta atrás, con la cadencia AJUSTADA A QUIÉN LA MIRA.
 *
 * Antes era un `timeout_add_seconds(…, 1, …)` fijo durante todo el plazo: con 8 h de Wake up,
 * 28 800 despertares del bucle principal para refrescar una cifra que casi siempre está oculta.
 * Este tick no decide la caducidad real —eso lo aplica `idle-action.sh` por su cuenta con
 * `until` y la guarda de pid—: solo alimenta la UI y lanza el aviso de fin.
 *
 * Al revés que en `suspensionFalsa.ts`, aquí NO vale «por minuto y fino por debajo de 90 s»:
 * los dos consumidores (`formatearTiempoRestante`: M:SS o H:MM:SS) enseñan SEGUNDOS siempre,
 * así que con alguno a la vista hace falta el tick de 1 s haya el plazo que haya. Por eso la
 * cadencia la pone la demanda (`pedirSegundosMantenerDespierto`):
 *
 *   · con algún consumidor visible → 1 s, como siempre.
 *   · sin ninguno → se duerme hasta la caducidad, con un tope de `ESPERA_MAXIMA_S`.
 *
 * El aviso de fin no se retrasa: la última espera es exactamente `restante`, y cada vuelta se
 * recalcula contra `instanteLimite`, que es un epoch ABSOLUTO. Lo que el monotónico no ve lo
 * cubren dos cosas: la suspensión, con `alReanudar` (CLOCK_MONOTONIC se congela al suspender y
 * la espera pendiente sonaría tarde: ver `servicios/sistema/reanudacion.ts`); y un salto del
 * reloj de pared hacia delante, con el tope, que lo acota a un minuto como mucho.
 */
const ESPERA_MAXIMA_S = 60

let demandasSegundos = 0
let escuchandoReanudacion = false

function programarTick() {
  detenerTemporizador()
  if (instanteLimite === null) return

  const restante = instanteLimite - instanteActual()
  if (restante <= 0) {
    fijarMantenerDespiertoActivo(false)
    notificarFin()
    return
  }
  establecerTiempoRestanteMantenerDespierto(restante)

  const espera = demandasSegundos > 0 ? 1 : Math.min(restante, ESPERA_MAXIMA_S)
  temporizador = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, espera, () => {
    temporizador = null
    programarTick()
    return GLib.SOURCE_REMOVE
  })
}

/**
 * Un consumidor que pinta los segundos se hace visible (la fila del menú de funciones, el
 * título del icono de la barra). Devuelve la función que lo suelta (idempotente). Al llegar
 * el primero se publica el valor al instante y se pasa a 1 s; al irse el último, el siguiente
 * tick ya vuelve a la espera larga.
 */
export function pedirSegundosMantenerDespierto(): () => void {
  demandasSegundos++
  if (demandasSegundos === 1 && instanteLimite !== null) programarTick()
  let suelto = false
  return () => {
    if (suelto) return
    suelto = true
    demandasSegundos = Math.max(0, demandasSegundos - 1)
  }
}

function programarCaducidad() {
  const minutos = interpretarMinutos(minutosMantenerDespierto.get())
  instanteLimite = minutos === null ? null : instanteActual() + minutos * 60
  // Con plazo, el primer `programarTick()` publica el restante; sin él, no lo publicaría nadie.
  if (instanteLimite === null) establecerTiempoRestanteMantenerDespierto(null)
  escribirEstado(true)
  // Perezoso: la suscripción a logind solo se abre el día que hay un plazo que vigilar, no en
  // `inicializarMantenerDespierto()`, que corre a t=0. No se desregistra (ver `alReanudar`).
  if (!escuchandoReanudacion && instanteLimite !== null) {
    escuchandoReanudacion = true
    alReanudar(() => { if (instanteLimite !== null) programarTick() })
  }
  programarTick()
}

export function fijarMantenerDespiertoActivo(activo: boolean) {
  if (activo) {
    establecerMantenerDespiertoActivo(true)
    programarCaducidad()
    sincronizarBloqueoApagado()
    return
  }
  if (!mantenerDespiertoActivo.get()) return
  establecerMantenerDespiertoActivo(false)
  sincronizarBloqueoApagado()
  instanteLimite = null
  establecerTiempoRestanteMantenerDespierto(null)
  detenerTemporizador()
  escribirEstado(false)
  reiniciarHypridle().catch(() => {})
}

/** Cambiar los minutos en activo reprograma la cuenta atrás inmediatamente. */
export function fijarMinutosMantenerDespierto(texto: string) {
  establecerMinutosMantenerDespierto(normalizarTextoMinutos(texto))
  if (mantenerDespiertoActivo.get()) programarCaducidad()
}

/** Publica en caliente si también debe mantenerse encendida la pantalla. */
export function fijarMantenerPantallaActiva(activa: boolean) {
  establecerMantenerPantallaActiva(activa)
  if (mantenerDespiertoActivo.get()) escribirEstado(true)
}

export function fijarBloquearApagado(activo: boolean) {
  establecerBloquearApagado(activo)
  sincronizarBloqueoApagado()
}

/** Cambia y persiste «al vencer la inactividad, entrar en suspensión falsa». No hace falta
 *  reescribir `wakeup.json`: el lado bash no conoce esta opción ni tiene por qué —lo único
 *  que hace es vetar, como siempre— y quien la consume es el puente de AGS. */
export function fijarSuspensionFalsaAlVencer(activa: boolean) {
  establecerSuspensionFalsaAlVencer(activa)
  guardarOpciones()
}

/** Limpia al iniciar cualquier veto heredado de otra sesión de AGS. */
export function inicializarMantenerDespierto(): void {
  escribirEstado(false)
}
