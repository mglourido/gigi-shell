import { createBinding } from "ags"
import AstalWp from "gi://AstalWp"
import type { CapturaAudio } from "./capturasMicrofono"
import { sincronizarOrigenes } from "./origenCapturas"

export function observarCapturasWp() {
  try {
    const audio = AstalWp.get_default()?.audio
    if (!audio) return null
    sincronizarOrigenes(audio.recorders ?? [])
    return createBinding(audio, "recorders")((capturas): CapturaAudio[] => capturas ?? [])
  } catch {
    return null
  }
}
