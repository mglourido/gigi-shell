import type AstalWp from "gi://AstalWp"
import { leerPredeterminadoAudio, observarPredeterminadoAudio } from "./predeterminadoAudio.ts"
import type { TipoMezcla } from "./presetsApps.ts"
import { claveDispositivo } from "./presetsDispositivos.ts"
import { obtenerAudioWirePlumber } from "./wireplumber"

export interface EstadoAudioPredeterminado {
  volumen: number
  silenciado: boolean
  clave: string
}

function datos(tipo: TipoMezcla, endpoint: AstalWp.Endpoint | null): EstadoAudioPredeterminado | null {
  return endpoint && {
    volumen: endpoint.volume,
    silenciado: endpoint.mute,
    clave: claveDispositivo(tipo, endpoint),
  }
}

export function leerEstadoAudioPredeterminado(tipo: TipoMezcla): EstadoAudioPredeterminado | null {
  const audio = obtenerAudioWirePlumber()
  return audio ? datos(tipo, leerPredeterminadoAudio(audio, tipo)) : null
}

export function alternarSilencioPredeterminado(tipo: TipoMezcla): void {
  const audio = obtenerAudioWirePlumber()
  const endpoint = audio && leerPredeterminadoAudio(audio, tipo)
  if (endpoint) endpoint.mute = !endpoint.mute
}

export function observarEstadoAudioPredeterminado(
  tipo: TipoMezcla,
  actualizar: (estado: EstadoAudioPredeterminado | null) => void,
): () => void {
  const audio = obtenerAudioWirePlumber()
  if (!audio) {
    actualizar(null)
    return () => {}
  }

  let soltarEndpoint = () => {}
  const dejarPredeterminado = observarPredeterminadoAudio(audio, tipo, (endpoint) => {
    soltarEndpoint()
    soltarEndpoint = () => {}
    const publicar = () => actualizar(datos(tipo, endpoint))
    if (endpoint) {
      const senales = ["notify::volume", "notify::mute"].map((senal) => endpoint.connect(senal, publicar))
      soltarEndpoint = () => senales.forEach((id) => endpoint.disconnect(id))
    }
    publicar()
  })

  return () => {
    dejarPredeterminado()
    soltarEndpoint()
  }
}
