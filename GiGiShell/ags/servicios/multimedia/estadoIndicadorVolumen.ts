// Estado del indicador de volumen de la barra, sobre la salida predeterminada viva. La vista
// (`modulos/barra/indicadores/audio/Volumen.tsx`) solo lo pinta y le pasa clic y rueda.
//
// ¿La salida por defecto son auriculares/cascos (BT o cable)?
//
// Por cable NO basta con mirar el sink. Esto asumía el perfil UCM "HiFi" (cada
// salida es un sink propio, con "Headphones" en el node.name), pero con el perfil
// ALSA clásico —el de esta máquina— altavoces y auriculares COMPARTEN un único
// sink cuyos campos son siempre genéricos (`name` null, `icon`
// "audio-card-analog-pci", `description` "Audio Interno Estéreo analógico"): al
// enchufar el jack no cambia ninguno de los tres, cambia el *puerto activo* del
// dispositivo, que Astal expone como `route` ("analog-output-headphones" /
// "Auriculares"). Sin mirar la ruta activa, el cable no se detectaba nunca.
//
// Por BT sí lo delata el endpoint (WirePlumber marca el icono "audio-headset"/
// "audio-headphones"), así que la búsqueda une icon + name + description + ruta
// activa para cubrir ambos casos. Ojo: la ruta ACTIVA (`route`), no la lista
// `routes` — ahí los auriculares siguen figurando aunque suene por los altavoces.

import type AstalWp from "gi://AstalWp"
import { createState } from "ags"
import type { EstadoVisibilidadBarra } from "../../estado/visibilidadBarra"
import { crearCicloVida } from "../../utilidades/cicloVida"
import { auricularSilenciado, iconoVolumen } from "./datosVolumen"
import { leerPredeterminadoAudio, observarPredeterminadoAudio } from "./predeterminadoAudio"
import { obtenerAudioWirePlumber } from "./wireplumber"

/** `null` si no hay audio: la barra no pinta el indicador. */
export function crearEstadoIndicadorVolumen(visibilidad: EstadoVisibilidadBarra) {
  const cicloVida = crearCicloVida()
  const audio = obtenerAudioWirePlumber()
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

  // Cachea con esta barra oculta: no re-renderiza, mantiene el último estado. Por `refrescar` y
  // no por `visible`, que al revelarse llega 200 ms tarde y se tragaba los cambios de ese hueco.
  const update = () => { if (visibilidad.refrescar.get()) sync() }

  // El altavoz por defecto puede cambiar (auriculares, BT, cambio de salida en QS).
  // Hay que re-enganchar las señales al nuevo dispositivo y actualizar la referencia
  // `speaker`: si no, el icono quedaría del dispositivo viejo y —peor— el clic/scroll
  // controlaría el volumen del dispositivo equivocado. La referencia se actualiza
  // siempre (para las interacciones); el render respeta su visibilidad local.
  let desconectarSpeaker: (() => void) | null = null
  const bindSpeaker = (s: AstalWp.Endpoint | null) => {
    if (s === speaker && desconectarSpeaker) return
    desconectarSpeaker?.()
    speaker = s
    desconectarSpeaker = speaker ? cicloVida.conectarSenales(speaker, [
      "notify::volume",
      "notify::mute",
      "notify::icon",
      "notify::description",
      "notify::route",
    ], update) : null
    update()
  }
  cicloVida.registrar(observarPredeterminadoAudio(audio, "speaker", bindSpeaker))

  // Al arrancar, WirePlumber puede no haber poblado aún icon/name/description del
  // endpoint, y además la barra puede ocultarse al arrancar (update() se ignora),
  // así que la detección de cascos fallaba hasta el primer hover. Forzamos varios
  // sync() diferidos —sync() no está condicionado por la visibilidad— para fijar el estado
  // correcto desde el inicio.
  const temporizadores = [400, 1200, 3000].map((retraso) => setTimeout(sync, retraso))
  cicloVida.registrar(() => temporizadores.forEach(clearTimeout))

  // Al volver visible, sincronizar con el estado real del hardware.
  // gnim invoca el callback sin argumentos → hay que leer .get().
  cicloVida.suscribir(visibilidad.refrescar, () => { if (visibilidad.refrescar.get()) sync() })

  return {
    icon,
    appearance,
    tooltip,
    slashed,
    alternarSilencio: () => { if (speaker) speaker.mute = !speaker.mute },
    desplazar: (dy: number) => {
      if (!speaker) return
      // Si otra app lo dejó por encima del 100 %, ese es el tope: subir no lo recorta.
      const tope = Math.max(1, speaker.volume)
      speaker.volume = Math.max(0, Math.min(tope, speaker.volume - dy * 0.05))
    },
  }
}
