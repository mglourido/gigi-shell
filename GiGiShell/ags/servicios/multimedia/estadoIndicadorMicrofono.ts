import AstalWp from "gi://AstalWp"
import { createState } from "ags"
import { crearCicloVida } from "../../utilidades/cicloVida"
import { hayUsoDeMicrofono } from "./capturasMicrofono"
import {
  clasificacionPendiente, origenCapturas, sincronizarOrigenes,
} from "./origenCapturas"

type EstadoIgnoradas = { get(): string[]; subscribe(callback: () => void): unknown }

/** Observa hardware, capturas y silencio; la barra solo presenta el estado. */
export function crearEstadoIndicadorMicrofono(ignoradas: EstadoIgnoradas) {
  const cicloVida = crearCicloVida()
  const [visible, setVisible] = createState(false)
  const [silenciado, setSilenciado] = createState(false)

  let audio: AstalWp.Audio | null = null
  try { audio = AstalWp.get_default()?.audio ?? null } catch { }
  let micro = audio?.defaultMicrophone ?? null

  const syncMute = () => setSilenciado(!!micro?.mute)
  const toggleMute = () => {
    if (!micro) return
    const siguiente = !micro.mute
    micro.mute = siguiente
    setSilenciado(siguiente)
  }

  if (audio) {
    const hayMicrofonoReal = () =>
      (audio!.microphones ?? []).some((endpoint) => {
        if (!endpoint.device) return false
        const route = endpoint.route
        return !route || route.available !== AstalWp.Available.NO
      })

    const sync = () => {
      sincronizarOrigenes(audio!.recorders)
      setVisible(hayMicrofonoReal() && hayUsoDeMicrofono(
        audio!.recorders,
        ignoradas.get(),
        origenCapturas.get(),
        clasificacionPendiente.get() ? "espera" : "cuenta",
      ))
    }
    sync()

    // Recalcular ambas condiciones en cada señal cubre altas que llegan antes
    // de que WirePlumber termine de asociar endpoint, device y route.
    cicloVida.conectarSenales(audio, [
      "recorder-added", "recorder-removed", "microphone-added", "microphone-removed",
      "device-added", "device-removed", "notify::recorders", "notify::microphones",
    ], sync)
    cicloVida.suscribir(ignoradas, sync)
    cicloVida.suscribir(origenCapturas, sync)
    cicloVida.suscribir(clasificacionPendiente, sync)

    let desconectarMicro: (() => void) | null = null
    const bindMic = (siguiente: AstalWp.Endpoint | null) => {
      desconectarMicro?.()
      micro = siguiente
      desconectarMicro = micro
        ? cicloVida.conectarSenales(micro, ["notify::mute"], syncMute)
        : null
      syncMute()
    }
    bindMic(micro)
    cicloVida.conectarSenales(audio, ["notify::default-microphone"], () => bindMic(audio!.defaultMicrophone))
  }

  return { visible, silenciado, toggleMute }
}
