import type AstalWp from "gi://AstalWp"
import type { TipoMezcla } from "./presetsApps"

function endpoints(audio: AstalWp.Audio, tipo: TipoMezcla) {
  return tipo === "speaker" ? audio.get_speakers() : audio.get_microphones()
}

export function leerPredeterminadoAudio(audio: AstalWp.Audio, tipo: TipoMezcla): AstalWp.Endpoint | null {
  const vivos = endpoints(audio, tipo)
  const predeterminado = tipo === "speaker" ? audio.defaultSpeaker : audio.defaultMicrophone
  return vivos.find(ep => ep.isDefault)
    ?? vivos.find(ep => ep.id === predeterminado?.id)
    ?? null
}

/** Astal puede omitir notify::default-speaker al retirarse o recrearse un nodo. */
export function observarPredeterminadoAudio(
  audio: AstalWp.Audio,
  tipo: TipoMezcla,
  alCambiar: (ep: AstalWp.Endpoint | null) => void,
): () => void {
  let vigilados: Array<[AstalWp.Endpoint, number]> = []
  const revisar = () => alCambiar(leerPredeterminadoAudio(audio, tipo))
  const soltar = () => {
    for (const [ep, id] of vigilados) ep.disconnect(id)
    vigilados = []
  }
  const renovar = () => {
    soltar()
    vigilados = endpoints(audio, tipo).map(ep => [ep, ep.connect("notify::is-default", revisar)])
    revisar()
  }

  const salida = tipo === "speaker"
  const lista = audio.connect(salida ? "notify::speakers" : "notify::microphones", renovar)
  const predeterminado = audio.connect(salida ? "notify::default-speaker" : "notify::default-microphone", revisar)
  renovar()
  return () => {
    audio.disconnect(lista)
    audio.disconnect(predeterminado)
    soltar()
  }
}
