// Spotify Connect consulta al abrir un consumidor y cuando MPRIS señala cambios.
// Un traslado a otro dispositivo sin cambio de pista se detecta en la siguiente apertura.
import GLib from "gi://GLib"
import { createState } from "ags"
import { estadoSpotify } from "../multimedia/mpris"
import { leerDispositivoActivo } from "./SpotifyService"
import type { DispositivoConnect } from "./dispositivoConnect"

type EstadoConnect = DispositivoConnect | null | undefined

const REBOTE_MS = 600
const FRESCURA_US = 3_000_000

const [connectSpotify, establecerConnect] = createState<EstadoConnect>(undefined)
export { connectSpotify }

let demandas = 0
let enVuelo = false
let repetir = false
let ultimaConsulta = 0
let rebote: number | null = null
let claveSpotify = ""

function publicar(valor: EstadoConnect) {
  const previo = connectSpotify.get()
  const igual = valor === previo || (!!valor && !!previo && valor.nombre === previo.nombre && valor.tipo === previo.tipo)
  if (!igual) establecerConnect(valor)
}

async function consultar() {
  if (enVuelo) { repetir = true; return }
  enVuelo = true
  ultimaConsulta = GLib.get_monotonic_time()
  try {
    publicar(await leerDispositivoActivo())
  } catch (_) {
    publicar(null)
  } finally {
    enVuelo = false
    if (repetir && demandas > 0) { repetir = false; programar(0) }
  }
}

function programar(ms: number) {
  if (rebote !== null) GLib.source_remove(rebote)
  rebote = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    rebote = null
    if (demandas > 0 && estadoSpotify.get()) void consultar()
    return GLib.SOURCE_REMOVE
  })
}

estadoSpotify.subscribe(() => {
  const e = estadoSpotify.get()
  if (!e) {
    // Sin Spotify no hay nada que preguntar; si vuelve, se pregunta de nuevo.
    claveSpotify = ""
    publicar(undefined)
    return
  }
  const clave = `${e.trackIdCrudo}|${e.reproduciendo}`
  if (clave === claveSpotify) return
  claveSpotify = clave
  if (demandas > 0) programar(REBOTE_MS)
})

/**
 * Un consumidor se hace visible. Devuelve la función que lo suelta (idempotente).
 * Mientras haya alguno, los cambios de Spotify refrescan el dispositivo.
 */
export function pedirDispositivoConnect(): () => void {
  demandas++
  if (estadoSpotify.get() && GLib.get_monotonic_time() - ultimaConsulta > FRESCURA_US) programar(0)
  let suelto = false
  return () => {
    if (suelto) return
    suelto = true
    demandas = Math.max(0, demandas - 1)
  }
}
