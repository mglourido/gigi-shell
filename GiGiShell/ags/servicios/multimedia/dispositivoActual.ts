// Parte con efectos de «dónde suena» (la regla pura está en
// `dispositivoReproduccion.ts`). La comparten el reproductor de Quick Settings y la
// tarjeta «Sonando» de Orion.
//
// SIN SONDEO. La Web API de Spotify solo se consulta:
//   - cuando un consumidor se hace visible (`pedirDispositivo()`: abrir Quick
//     Settings u Orion), si la última respuesta tiene más de unos segundos;
//   - y, mientras alguno está visible, cuando el MPRIS de Spotify cambia de pista o
//     de estado (con rebote: un cambio de pista trae una ráfaga de `notify`).
// Con todo cerrado no se hace ninguna petición, suene lo que suene. Lo que no se ve
// llegar por MPRIS (pasar la reproducción al móvil sin tocar la pista) se corrige
// en la siguiente apertura.

import GLib from "gi://GLib"
import AstalWp from "gi://AstalWp"
import { createState } from "ags"
import { estadoSpotify, type EstadoReproductor } from "./mpris"
import { isConfigured, leerDispositivoActivo } from "../spotify/SpotifyService"
import {
  resolverDispositivo, type EstadoConnect, type DispositivoReproduccion,
} from "./dispositivoReproduccion"

const REBOTE_MS = 600
const FRESCURA_US = 3_000_000

/** Dispositivo de Spotify Connect (ver `EstadoConnect`). Fuente reactiva de los consumidores. */
export const [connectSpotify, establecerConnect] = createState<EstadoConnect>(undefined)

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
    publicar((await isConfigured()) ? await leerDispositivoActivo() : null)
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
export function pedirDispositivo(): () => void {
  demandas++
  if (estadoSpotify.get() && GLib.get_monotonic_time() - ultimaConsulta > FRESCURA_US) programar(0)
  let suelto = false
  return () => {
    if (suelto) return
    suelto = true
    demandas = Math.max(0, demandas - 1)
  }
}

/** Nombres de la salida de audio por defecto de este PC, el más legible primero. */
function salidasLocales(): string[] {
  try {
    const altavoz = AstalWp.get_default()?.audio?.defaultSpeaker
    if (!altavoz) return []
    let nick: string | null = null
    try { nick = altavoz.get_pw_property("node.nick") } catch (_) {}
    return [nick, altavoz.description, altavoz.name].filter((s): s is string => !!s && !!s.trim())
  } catch (_) {
    return []
  }
}

/** Dónde suena el reproductor de `estado`; `null` si aún no se sabe (no se pinta nada). */
export function describirDispositivo(estado: EstadoReproductor | null): DispositivoReproduccion | null {
  if (!estado) return null
  return resolverDispositivo({
    esSpotify: estado.esSpotify,
    connect: connectSpotify.get(),
    salidasLocales: salidasLocales(),
    hostname: GLib.get_host_name() || "",
  })
}
