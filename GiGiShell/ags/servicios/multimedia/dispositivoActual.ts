import GLib from "gi://GLib"
import type { EstadoReproductor } from "./mpris"
import { connectSpotify, pedirDispositivoConnect } from "../spotify/connect"
import { resolverDispositivo, type DispositivoReproduccion } from "./dispositivoReproduccion"
import { obtenerAudioWirePlumber } from "./wireplumber"

export { connectSpotify as cambiosDispositivo, pedirDispositivoConnect as pedirDispositivo }

/** Nombres de la salida de audio por defecto de este PC, el más legible primero. */
function salidasLocales(): string[] {
  try {
    const altavoz = obtenerAudioWirePlumber()?.defaultSpeaker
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
