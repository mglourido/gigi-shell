import { execAsync } from "ags/process"
import AstalWp from "gi://AstalWp"
import GLib from "gi://GLib"
import { esSalidaDigital, esEndpointMuerto, type InfoEndpoint } from "./endpointsAudio"

const AUDIO_SETTLE_MS = 1500

// El nombre de nodo es la única señal fiable para reconocer una salida de pantalla:
// `Endpoint.name` viene a null, y el `icon` es el mismo ("audio-card-analog-pci") en
// el HDMI que en el analógico. Las claves de `wpctl inspect` no se traducen; la
// `description` sí, así que buscar "(HDMI)" ahí dependería del locale.
//
// El endpoint YA lo lleva en `node.name` (`get_pw_property`), así que el `wpctl
// inspect` queda solo de red: en el instante de `speaker-added` las propiedades
// del proxy pueden no estar pobladas todavía, y ahí sí hace falta preguntar fuera.
export async function nodeNameOf(ep: AstalWp.Endpoint): Promise<string> {
  const propio = nodeNameSync(ep)
  if (propio) return propio
  const out = await execAsync(["wpctl", "inspect", String(ep.id)]).catch(() => "")
  return /node\.name\s*=\s*"([^"]+)"/.exec(out)?.[1] ?? ""
}
function nodeNameSync(ep: AstalWp.Endpoint): string {
  try { return ep.get_pw_property("node.name") ?? "" } catch { return "" }
}

/** Traduce un `AstalWp.Endpoint` a los cuatro datos que necesita el filtro puro
 * de `servicios/multimedia/endpointsAudio.ts`. Todo va entre try: `route` es un
 * boxed que puede venir a null mientras WirePlumber aún enumera. */
export function infoEndpoint(ep: AstalWp.Endpoint): InfoEndpoint {
  let disponibilidadRuta: number | null = null
  let disponibilidadRutas: number[] = []
  try { disponibilidadRuta = ep.route ? ep.route.available : null } catch { }
  try { disponibilidadRutas = (ep.routes ?? []).map((r) => r.available) } catch { }
  return { id: ep.id, nodeName: nodeNameSync(ep), disponibilidadRuta, disponibilidadRutas }
}

/** Guarda la preferencia persistente de WirePlumber (default.configured.audio.*). */
export async function setDefaultEndpoint(id: number) {
  return execAsync(["wpctl", "set-default", String(id)])
}

export function iniciarCambioSalidaAudio() {
  try {
    const wp = AstalWp.get_default()
    const audio = wp?.audio
    if (audio) {
      let settled = false
      let settleTimer: number | null = null

      const armSettle = () => {
        if (settleTimer !== null) GLib.source_remove(settleTimer)
        settleTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, AUDIO_SETTLE_MS, () => {
          settleTimer = null
          // Sin endpoints todavía, WirePlumber no ha enumerado nada: seguir esperando,
          // o la ráfaga que está por llegar se tomaría por conexiones reales.
          if (audio.get_speakers().length === 0) armSettle()
          else settled = true
          return GLib.SOURCE_REMOVE
        })
      }
      armSettle()

      // Un solo `set-default` por ráfaga: si entran dos endpoints casi a la vez, dos
      // execAsync concurrentes pueden resolverse en cualquier orden. Esto los colapsa
      // y deja ganar al último *pedido*, no al último en terminar.
      const switchOnConnect = (skipDisplayOutputs: boolean) => {
        let pending: AstalWp.Endpoint | null = null
        let timer: number | null = null
        return (ep: AstalWp.Endpoint) => {
          pending = ep
          if (timer !== null) GLib.source_remove(timer)
          timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
            timer = null
            const target = pending
            pending = null
            if (target === null) return GLib.SOURCE_REMOVE
            void (async () => {
              if (skipDisplayOutputs && esSalidaDigital(await nodeNameOf(target))) return
              // Un endpoint que el hardware da por muerto tampoco es destino, y aquí
              // el caso NO es teórico: la entrada analógica de la placa (sin nada en
              // ningún jack) se recrea al cambiar el perfil de la tarjeta y llegaba
              // como "micrófono recién conectado", robándole la entrada a los cascos.
              if (esEndpointMuerto(infoEndpoint(target))) return
              await setDefaultEndpoint(target.id)
            })().catch(() => {})
            return GLib.SOURCE_REMOVE
          })
        }
      }
      const switchSpeaker = switchOnConnect(true)
      const switchMic = switchOnConnect(false)

      audio.connect("speaker-added", (_, speaker) => {
        if (!settled) { armSettle(); return }
        switchSpeaker(speaker)
      })
      audio.connect("microphone-added", (_, mic) => {
        if (!settled) { armSettle(); return }
        switchMic(mic)
      })
    }
  } catch (e) {
    console.error("Failed to init audio switch-on-connect", e)
  }
}
