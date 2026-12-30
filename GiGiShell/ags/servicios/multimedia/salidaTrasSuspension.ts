import type AstalWp from "gi://AstalWp"
import GLib from "gi://GLib"
import { alReanudar, alSuspender } from "../sistema/reanudacion"
import { esEndpointMuerto, esSalidaDigital, type InfoEndpoint } from "./endpointsAudio"
import { leerPredeterminadoAudio } from "./predeterminadoAudio"

const INTERVALO_MS = 500
const INTENTOS = 20
/** Margen tras el último cambio: las altas finales de la misma ráfaga no deben pisarlo. */
const INTENTOS_ASENTAMIENTO = 4

/**
 * Durante los diez segundos que siguen a una suspensión, mantiene como salida `protegida`: la que
 * sonaba al suspender o, si después se elige o se conecta otra, esa otra (`proteger`).
 */
export function vigilarSalidaTrasSuspension(
  audio: AstalWp.Audio,
  info: (ep: AstalWp.Endpoint) => InfoEndpoint,
  /** Salida elegida de forma persistente ("" si no hay ninguna), o null si no se pudo leer. */
  leerPreferencia: () => Promise<string | null>,
  reaplicar: (ep: AstalWp.Endpoint, nombre: string, vigente: () => boolean) => Promise<boolean>,
) {
  let protegida: { nombre: string } | null = null
  /** Nodo sobre el que ya se actuó: solo se repite si el aparato desaparece y vuelve. */
  let idAplicado: number | null = null
  let conocidas = new Set<string>()
  let restantes = 0
  let temporizador: number | null = null
  let esperandoReanudacion = false
  let ciclo = 0

  const nombreUtil = (ep: AstalWp.Endpoint) => {
    const datos = info(ep)
    return esEndpointMuerto(datos) ? "" : datos.nodeName
  }
  const esNueva = (nombre: string) => nombre !== "" && !esSalidaDigital(nombre) && !conocidas.has(nombre)

  const cancelar = () => {
    ciclo++
    protegida = null
    idAplicado = null
    esperandoReanudacion = false
    if (temporizador !== null) GLib.source_remove(temporizador)
    temporizador = null
  }
  const proteger = (ep: AstalWp.Endpoint) => {
    if (protegida === null) return
    const nombre = info(ep).nodeName
    if (!nombre) { cancelar(); return }
    protegida = { nombre }
    idAplicado = ep.id
    for (const salida of [ep, ...audio.get_speakers()]) conocidas.add(info(salida).nodeName)
    restantes = Math.max(restantes, INTENTOS_ASENTAMIENTO)
  }

  alSuspender(() => {
    cancelar()
    esperandoReanudacion = true
    const ep = leerPredeterminadoAudio(audio, "speaker")
    const nombre = ep && nombreUtil(ep)
    if (nombre) protegida = { nombre }
    conocidas = new Set(audio.get_speakers().map(salida => info(salida).nodeName))
  })
  alReanudar(() => {
    if (!esperandoReanudacion) return
    esperandoReanudacion = false
    if (protegida === null) return

    const este = ciclo
    restantes = INTENTOS
    const preferenciaInicial = leerPreferencia()

    const revisar = async () => {
      const previa = protegida!
      const vigente = () => protegida === previa
      const salidas = audio.get_speakers()
      const ep = salidas.find(salida => nombreUtil(salida) === previa.nombre)
      if (!ep) idAplicado = null
      // Lo conectado durante la suspensión gana: lo selecciona su propia alta.
      if (!ep || ep.id === idAplicado || salidas.some(salida => esNueva(nombreUtil(salida)))) return

      const [inicial, actual] = await Promise.all([preferenciaInicial, leerPreferencia()])
      if (!vigente()) return
      // WirePlumber no escribe la preferencia por su cuenta: si cambió, alguien eligió otra salida.
      if (inicial !== null && actual && actual !== inicial && actual !== previa.nombre) {
        protegida = { nombre: actual }
        idAplicado = null
      } else if (await reaplicar(ep, previa.nombre, vigente) && vigente()) {
        idAplicado = ep.id
        restantes = Math.max(restantes, INTENTOS_ASENTAMIENTO)
      }
    }
    const programar = () => {
      temporizador = GLib.timeout_add(GLib.PRIORITY_DEFAULT, INTERVALO_MS, () => {
        temporizador = null
        // WirePlumber puede estar reconstruyendo el grafo: un fallo se reintenta.
        void revisar().catch(() => {}).then(() => {
          if (ciclo !== este) return
          if (--restantes > 0) programar()
          else cancelar()
        })
        return GLib.SOURCE_REMOVE
      })
    }
    programar()
  })

  return {
    proteger,
    /** Alta que no es una conexión, sino una salida anterior a la suspensión que se recrea. */
    esReaparicion: (nombre: string) => protegida !== null && (!nombre || conocidas.has(nombre)),
  }
}
