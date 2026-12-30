import { execAsync } from "ags/process"
import AstalWp from "gi://AstalWp"
import GLib from "gi://GLib"
import { etiquetaEndpoint, esSalidaDigital, esEndpointMuerto, type InfoEndpoint } from "./endpointsAudio"
import type { TipoMezcla } from "./presetsApps"

const AUDIO_SETTLE_MS = 1500

function propiedadNodo(ep: AstalWp.Endpoint, clave: string): string | null {
  try { return ep.get_pw_property(clave) ?? null } catch { return null }
}

async function nombreNodo(ep: AstalWp.Endpoint): Promise<string> {
  const propio = propiedadNodo(ep, "node.name")
  if (propio) return propio

  // Las propiedades del proxy pueden tardar en llegar tras speaker-added.
  try {
    const salida = await execAsync(["wpctl", "inspect", String(ep.id)])
    return /node\.name\s*=\s*"([^"]+)"/.exec(salida)?.[1] ?? ""
  } catch {
    return ""
  }
}

export function etiquetarEndpointAudio(ep: AstalWp.Endpoint) {
  return etiquetaEndpoint({
    nick: propiedadNodo(ep, "node.nick"),
    descripcion: ep.description,
    perfil: propiedadNodo(ep, "device.profile.description"),
    nombre: ep.name,
  })
}

/** Traduce un `AstalWp.Endpoint` a los cuatro datos que necesita el filtro puro
 * de `servicios/multimedia/endpointsAudio.ts`. Todo va entre try: `route` es un
 * boxed que puede venir a null mientras WirePlumber aún enumera. */
export function infoEndpoint(ep: AstalWp.Endpoint): InfoEndpoint {
  let disponibilidadRuta: number | null = null
  let disponibilidadRutas: number[] = []
  try { disponibilidadRuta = ep.route ? ep.route.available : null } catch { }
  try { disponibilidadRutas = (ep.routes ?? []).map((r) => r.available) } catch { }
  return { id: ep.id, nodeName: propiedadNodo(ep, "node.name") ?? "", disponibilidadRuta, disponibilidadRutas }
}

/** Guarda la preferencia persistente de WirePlumber (default.configured.audio.*). */
async function setDefaultEndpoint(id: number) {
  return execAsync(["wpctl", "set-default", String(id)])
}

const selecciones = new Map<TipoMezcla, Promise<void>>()

/** Cambia el predeterminado y mueve los flujos que ya tenían un destino fijado. */
export function seleccionarDispositivoAudio(ep: AstalWp.Endpoint, tipo: TipoMezcla): Promise<void> {
  const anterior = selecciones.get(tipo) ?? Promise.resolve()
  const vigente = () => selecciones.get(tipo) === seleccion
  const seleccion: Promise<void> = anterior.then(async () => {
    if (!vigente()) return
    await setDefaultEndpoint(ep.id).catch(() => {})
    if (!vigente()) return

    const nombre = await nombreNodo(ep)
    if (!nombre || !vigente()) return

    const lista = tipo === "speaker" ? "sink-inputs" : "source-outputs"
    const mover = tipo === "speaker" ? "move-sink-input" : "move-source-output"
    const flujos = await execAsync(["pactl", "list", "short", lista])
    for (const [, id] of flujos.matchAll(/^(\d+)\t/gm)) {
      if (!vigente()) return
      // Un flujo puede desaparecer mientras se cambia de dispositivo.
      try { await execAsync(["pactl", "--", mover, id, nombre]) } catch {}
    }
  }).catch(() => {}).finally(() => {
    if (vigente()) selecciones.delete(tipo)
  })
  selecciones.set(tipo, seleccion)
  return seleccion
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
              if (skipDisplayOutputs && esSalidaDigital(await nombreNodo(target))) return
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
