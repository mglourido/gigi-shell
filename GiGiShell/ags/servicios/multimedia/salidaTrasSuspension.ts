import type AstalWp from "gi://AstalWp"
import GLib from "gi://GLib"
import { alReanudar, alSuspender } from "../sistema/reanudacion"
import { leerPredeterminadoAudio } from "./predeterminadoAudio"

type SalidaGuardada = { id: number; nombre: string }

const INTERVALO_MS = 500
const INTENTOS = 20
const ASENTAMIENTO_MS = 1500

export function vigilarSalidaTrasSuspension(
  audio: AstalWp.Audio,
  nombreSiDisponible: (ep: AstalWp.Endpoint) => string | null,
  reaplicar: (ep: AstalWp.Endpoint, previa: SalidaGuardada, vigente: () => boolean) => Promise<boolean>,
) {
  let guardada: SalidaGuardada | null = null
  let temporizador: number | null = null
  let esperandoReanudacion = false

  const cancelar = () => {
    guardada = null
    esperandoReanudacion = false
    if (temporizador !== null) GLib.source_remove(temporizador)
    temporizador = null
  }
  const programar = (ms: number, ejecutar: () => void) => {
    temporizador = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      temporizador = null
      ejecutar()
      return GLib.SOURCE_REMOVE
    })
  }

  alSuspender(() => {
    cancelar()
    esperandoReanudacion = true
    const ep = leerPredeterminadoAudio(audio, "speaker")
    const nombre = ep && nombreSiDisponible(ep)
    if (ep && nombre) guardada = { id: ep.id, nombre }
  })
  alReanudar(() => {
    if (!esperandoReanudacion) return
    esperandoReanudacion = false
    const previa = guardada
    if (!previa) return

    let intentos = 0
    const vigente = () => guardada === previa
    const intentar = async () => {
      let restaurada = false
      try {
        const ep = audio.get_speakers().find(salida => nombreSiDisponible(salida) === previa.nombre)
        if (ep) restaurada = await reaplicar(ep, previa, vigente)
      } catch {
        // WirePlumber puede estar reconstruyendo el grafo.
      }
      if (restaurada) {
        // Las últimas altas de la misma ráfaga tampoco deben pisar la salida restaurada.
        if (vigente()) programar(ASENTAMIENTO_MS, cancelar)
      } else if (vigente()) {
        if (++intentos < INTENTOS) programar(INTERVALO_MS, () => void intentar())
        else cancelar()
      }
    }
    programar(INTERVALO_MS, () => void intentar())
  })

  return { cancelar, pendiente: () => guardada !== null }
}
