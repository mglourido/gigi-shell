import { createState } from "ags"
import { alReanudar } from "../../../servicios/sistema/reanudacion.ts"
import { actualizarTiempoSuspendido, tiempoTranscurridoMs } from "../../../servicios/sistema/tiempoTranscurrido.ts"
import { crearEspera } from "../../../utilidades/espera.ts"
import { avisarFinTemporizador } from "../notificarAviso.ts"
import { cronometroInicial, temporizadorInicial } from "./tipos.ts"
import * as tiempos from "./tiempos.ts"

const [temporizador, establecerTemporizador] = createState(temporizadorInicial())
const [cronometro, establecerCronometro] = createState(cronometroInicial())
export { temporizador, cronometro }

const vencimiento = crearEspera()
const MAX_TIMEOUT_MS = 0xffff_ffff // GLib.timeout_add recibe un guint.

function armarTemporizador() {
  vencimiento.cancelar()
  const actual = temporizador.get()
  if (actual.estado !== "corriendo" || actual.venceEn === null) return

  const ahora = tiempoTranscurridoMs()
  if (tiempos.haVencido(actual, ahora)) {
    establecerTemporizador(tiempos.cancelarTemporizador(actual))
    avisarFinTemporizador()
    return
  }
  vencimiento.programar(Math.min(MAX_TIMEOUT_MS, tiempos.restanteTemporizador(actual, ahora)), armarTemporizador)
}

export function iniciarTemporizador() {
  establecerTemporizador(tiempos.iniciarTemporizador(temporizador.get(), tiempoTranscurridoMs()))
  armarTemporizador()
}

export function pausarTemporizador() {
  const actual = temporizador.get()
  const ahora = tiempoTranscurridoMs()
  if (tiempos.haVencido(actual, ahora)) {
    armarTemporizador()
    return
  }
  establecerTemporizador(tiempos.pausarTemporizador(actual, ahora))
  vencimiento.cancelar()
}

export function continuarTemporizador() {
  establecerTemporizador(tiempos.continuarTemporizador(temporizador.get(), tiempoTranscurridoMs()))
  armarTemporizador()
}

export function cancelarTemporizador() {
  establecerTemporizador(tiempos.cancelarTemporizador(temporizador.get()))
  vencimiento.cancelar()
}

export function fijarDuracionTemporizador(ms: number) {
  establecerTemporizador(tiempos.fijarDuracion(temporizador.get(), ms))
}

export function restanteTemporizadorAhora() {
  return tiempos.restanteTemporizador(temporizador.get(), tiempoTranscurridoMs())
}

export function iniciarCronometro() {
  establecerCronometro(tiempos.iniciarCronometro(cronometro.get(), tiempoTranscurridoMs()))
}

export function pausarCronometro() {
  establecerCronometro(tiempos.pausarCronometro(cronometro.get(), tiempoTranscurridoMs()))
}

export function reiniciarCronometro() {
  establecerCronometro(tiempos.reiniciarCronometro())
}

export function inicializarContadores() {
  actualizarTiempoSuspendido()
  // `reloj.ts` ya ha sumado la suspensión: se registra al cargarse, antes que esta escucha.
  alReanudar(armarTemporizador)
}
