import { createBinding } from "ags"
import type { CapturaAudio } from "./capturasMicrofono"
import { sincronizarOrigenes } from "./origenCapturas"
import { obtenerAudioWirePlumber } from "./wireplumber"

export function observarCapturasWp() {
  try {
    const audio = obtenerAudioWirePlumber()
    if (!audio) return null
    sincronizarOrigenes(audio.recorders ?? [])
    return createBinding(audio, "recorders")((capturas): CapturaAudio[] => capturas ?? [])
  } catch {
    return null
  }
}
