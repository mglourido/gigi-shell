import { execAsync } from "ags/process"
import AstalWp from "gi://AstalWp"
import GLib from "gi://GLib"
import { etiquetaEndpoint, esSalidaDigital, esEndpointMuerto, type InfoEndpoint } from "./endpointsAudio"
import type { TipoMezcla } from "./presetsApps"
import { vigilarSalidaTrasSuspension } from "./salidaTrasSuspension"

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

const selecciones = new Map<TipoMezcla, Promise<boolean>>()
let cancelarRecuperacion = () => {}

function encolarSeleccion(
  tipo: TipoMezcla,
  aplicar: (vigente: () => boolean) => Promise<boolean>,
): Promise<boolean> {
  const anterior = selecciones.get(tipo) ?? Promise.resolve(false)
  const vigente = () => selecciones.get(tipo) === seleccion
  const seleccion: Promise<boolean> = anterior.then(() => vigente() && aplicar(vigente))
    .catch(() => false).finally(() => {
      if (vigente()) selecciones.delete(tipo)
    })
  selecciones.set(tipo, seleccion)
  return seleccion
}

async function moverFlujos(tipo: TipoMezcla, nombre: string, vigente: () => boolean, desde?: string) {
  const lista = tipo === "speaker" ? "sink-inputs" : "source-outputs"
  const mover = tipo === "speaker" ? "move-sink-input" : "move-source-output"
  const flujos = await execAsync(["pactl", "list", "short", lista])
  for (const [, id, destino] of flujos.matchAll(/^(\d+)\t([^\t\r\n]*)/gm)) {
    if (!vigente()) return
    if (desde !== undefined && destino !== desde) continue
    // Un flujo puede desaparecer mientras se cambia de dispositivo.
    try { await execAsync(["pactl", "--", mover, id, nombre]) } catch {}
  }
}

/** Cambia el predeterminado y mueve los flujos que ya tenían un destino fijado. */
export async function seleccionarDispositivoAudio(ep: AstalWp.Endpoint, tipo: TipoMezcla): Promise<void> {
  if (tipo === "speaker") cancelarRecuperacion()
  await encolarSeleccion(tipo, async vigente => {
    await setDefaultEndpoint(ep.id).catch(() => {})
    if (!vigente()) return false
    const nombre = await nombreNodo(ep)
    if (nombre && vigente()) await moverFlujos(tipo, nombre, vigente)
    return true
  })
}

export function iniciarCambioSalidaAudio() {
  try {
    const wp = AstalWp.get_default()
    const audio = wp?.audio
    if (audio) {
      const nombreDisponible = (ep: AstalWp.Endpoint) =>
        esEndpointMuerto(infoEndpoint(ep)) ? null : propiedadNodo(ep, "node.name")
      const recuperacion = vigilarSalidaTrasSuspension(
        audio,
        nombreDisponible,
        (ep, previa, pendiente) => encolarSeleccion("speaker", async enTurno => {
          const vigente = () => pendiente() && enTurno()
          if (!vigente()) return false

          // PipeWire puede estar usando otro destino aunque Astal conserve el anterior.
          let actual = ""
          try { actual = (await execAsync(["pactl", "get-default-sink"])).trim() } catch {}
          if (!vigente()) return false
          const presente = audio.get_speakers().some(salida => salida.id === ep.id
            && nombreDisponible(salida) === previa.nombre)
          if (!presente) return false
          if (actual === previa.nombre && ep.id === previa.id) return true
          await setDefaultEndpoint(ep.id)
          if (!vigente() || !actual || actual === previa.nombre) return true

          // Solo se trasladan los flujos que quedaron en la salida de reserva.
          const salidas = await execAsync(["pactl", "list", "short", "sinks"]).catch(() => "")
          const anterior = [...salidas.matchAll(/^(\d+)\t([^\t\r\n]*)/gm)]
            .find(([, , nombre]) => nombre === actual)?.[1]
          if (vigente() && anterior !== undefined) {
            await moverFlujos("speaker", previa.nombre, vigente, anterior).catch(() => {})
          }
          return true
        }),
      )
      cancelarRecuperacion = recuperacion.cancelar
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
            if (target === null || (skipDisplayOutputs && recuperacion.pendiente())) return GLib.SOURCE_REMOVE
            void encolarSeleccion(skipDisplayOutputs ? "speaker" : "mic", async vigente => {
              if (skipDisplayOutputs && esSalidaDigital(await nombreNodo(target))) return false
              if (!vigente() || (skipDisplayOutputs && recuperacion.pendiente())) return false
              if (esEndpointMuerto(infoEndpoint(target))) return false
              await setDefaultEndpoint(target.id)
              return true
            })
            return GLib.SOURCE_REMOVE
          })
        }
      }
      const switchSpeaker = switchOnConnect(true)
      const switchMic = switchOnConnect(false)

      audio.connect("speaker-added", (_, speaker) => {
        if (!settled) { armSettle(); return }
        if (!recuperacion.pendiente()) switchSpeaker(speaker)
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
