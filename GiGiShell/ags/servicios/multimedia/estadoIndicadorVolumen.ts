import AstalWp from "gi://AstalWp"
import { createState } from "ags"
import type { EstadoVisibilidadBarra } from "../../estado/visibilidadBarra"
import { leerPredeterminadoAudio, observarPredeterminadoAudio } from "./predeterminadoAudio"
import { crearCicloVida } from "../../utilidades/cicloVida"
import { auricularSilenciado, iconoVolumen } from "./datosVolumen"

/** Observa y controla el altavoz actual; la barra solo dibuja el resultado. */
export function crearEstadoIndicadorVolumen(visibilidad: EstadoVisibilidadBarra) {
  const cicloVida = crearCicloVida()
  const audio = AstalWp.get_default()?.audio
  if (!audio) return null

  let speaker = leerPredeterminadoAudio(audio, "speaker")
  const [icon, setIcon] = createState(iconoVolumen(speaker))
  const [appearance, setAppearance] = createState(
    speaker ? (speaker.mute ? "muted" : "normal") : "no-output",
  )
  const [tooltip, setTooltip] = createState(
    speaker ? `${Math.round(speaker.volume * 100)}` : "Sin dispositivo de salida",
  )
  const [slashed, setSlashed] = createState(auricularSilenciado(speaker))

  const sync = () => {
    setIcon(iconoVolumen(speaker))
    setAppearance(speaker ? (speaker.mute ? "muted" : "normal") : "no-output")
    setTooltip(speaker ? `${Math.round(speaker.volume * 100)}` : "Sin dispositivo de salida")
    setSlashed(auricularSilenciado(speaker))
  }
  const update = () => { if (visibilidad.refrescar.get()) sync() }

  let desconectarSpeaker: (() => void) | null = null
  const bindSpeaker = (s: AstalWp.Endpoint | null) => {
    if (s === speaker && desconectarSpeaker) return
    desconectarSpeaker?.()
    speaker = s
    desconectarSpeaker = speaker ? cicloVida.conectarSenales(speaker, [
      "notify::volume", "notify::mute", "notify::icon", "notify::description", "notify::route",
    ], update) : null
    update()
  }
  cicloVida.registrar(observarPredeterminadoAudio(audio, "speaker", bindSpeaker))

  // WirePlumber puede completar los metadatos de ruta después del alta; estas
  // lecturas fijan icono y auricular aunque la barra arranque oculta.
  const temporizadores = [400, 1200, 3000].map((retraso) => setTimeout(sync, retraso))
  cicloVida.registrar(() => temporizadores.forEach(clearTimeout))
  cicloVida.suscribir(visibilidad.refrescar, () => {
    if (visibilidad.refrescar.get()) sync()
  })

  return {
    icon,
    appearance,
    tooltip,
    slashed,
    toggleMute: () => { if (speaker) speaker.mute = !speaker.mute },
    scroll: (dy: number) => {
      if (!speaker) return
      const tope = Math.max(1, speaker.volume)
      speaker.volume = Math.max(0, Math.min(tope, speaker.volume - dy * 0.05))
    },
  }
}
