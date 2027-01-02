import { execAsync } from "ags/process"
import type AstalWp from "gi://AstalWp"
import GLib from "gi://GLib"
import { etiquetaEndpoint, esSalidaDigital, esEndpointMuerto, type InfoEndpoint } from "./endpointsAudio"
import { clasificarCapturas } from "./capturasMicrofono"
import type { TipoMezcla } from "./presetsApps"
import { vigilarSalidaTrasSuspension } from "./salidaTrasSuspension"
import { obtenerWirePlumber } from "./wireplumber"

const AUDIO_SETTLE_MS = 1500
const LIMITE_ORDEN_S = 3

/** Con límite: las selecciones van en cola y una orden colgada bloquearía todas las siguientes. */
function ejecutarAudio(argv: string[]): Promise<string> {
  return execAsync(["timeout", String(LIMITE_ORDEN_S), ...argv])
}

function propiedadNodo(ep: AstalWp.Endpoint, clave: string): string | null {
  try { return ep.get_pw_property(clave) ?? null } catch { return null }
}

async function nombreNodo(ep: AstalWp.Endpoint): Promise<string> {
  const propio = propiedadNodo(ep, "node.name")
  if (propio) return propio

  // Las propiedades del proxy pueden tardar en llegar tras speaker-added.
  try {
    const salida = await ejecutarAudio(["wpctl", "inspect", String(ep.id)])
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
  return ejecutarAudio(["wpctl", "set-default", String(id)])
}

async function leerSalidaPreferida(): Promise<string | null> {
  try {
    const salida = await ejecutarAudio(["pw-metadata", "-n", "default", "0", "default.configured.audio.sink"])
    const valor = /value:'(.*)' type:/.exec(salida)?.[1]
    return valor ? JSON.parse(valor).name ?? "" : ""
  } catch {
    return null
  }
}

const selecciones = new Map<TipoMezcla, Promise<boolean>>()
/** Orden de llegada de clics y altas: comprobar un alta puede tardar más que el clic siguiente. */
let ultimoPedido = 0
const ultimaEleccion = new Map<TipoMezcla, number>()
let protegerSalida = (_ep: AstalWp.Endpoint) => {}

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

/** Índices de los flujos que siguen al dispositivo; `desde` los limita a los de una salida. */
async function flujosDe(tipo: TipoMezcla, desde?: string): Promise<string[]> {
  if (tipo === "mic") {
    // Lo que graba el audio del sistema no es un micrófono: moverlo dejaría esa grabación sin él.
    const capturas = clasificarCapturas(await ejecutarAudio(["pactl", "-f", "json", "list", "source-outputs"]))
    return [...capturas].filter(([, origen]) => origen === "microfono").map(([id]) => String(id))
  }
  const flujos = await ejecutarAudio(["pactl", "list", "short", "sink-inputs"])
  return [...flujos.matchAll(/^(\d+)\t([^\t\r\n]*)/gm)]
    .filter(([, , destino]) => desde === undefined || destino === desde).map(([, id]) => id)
}

async function moverFlujos(tipo: TipoMezcla, nombre: string, vigente: () => boolean, desde?: string) {
  const mover = tipo === "speaker" ? "move-sink-input" : "move-source-output"
  for (const id of await flujosDe(tipo, desde)) {
    if (!vigente()) return
    // Un flujo puede desaparecer mientras se cambia de dispositivo.
    try { await ejecutarAudio(["pactl", "--", mover, id, nombre]) } catch {}
  }
}

/** Cambia el predeterminado y mueve los flujos que ya tenían un destino fijado. */
export async function seleccionarDispositivoAudio(ep: AstalWp.Endpoint, tipo: TipoMezcla): Promise<void> {
  ultimaEleccion.set(tipo, ++ultimoPedido)
  if (tipo === "speaker") protegerSalida(ep)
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
    const wp = obtenerWirePlumber()
    const audio = wp?.audio
    if (audio) {
      const recuperacion = vigilarSalidaTrasSuspension(
        audio,
        infoEndpoint,
        leerSalidaPreferida,
        (ep, nombre, pendiente) => encolarSeleccion("speaker", async enTurno => {
          const vigente = () => pendiente() && enTurno()
          if (!vigente()) return false

          // PipeWire puede estar usando otro destino aunque Astal conserve el anterior.
          const actual = (await ejecutarAudio(["pactl", "get-default-sink"])).trim()
          if (!vigente() || !actual) return false
          // Escribirla aquí convertiría en preferencia una salida que nadie ha elegido.
          if (actual === nombre) return true
          const presente = audio.get_speakers().some(salida => salida.id === ep.id
            && infoEndpoint(salida).nodeName === nombre && !esEndpointMuerto(infoEndpoint(salida)))
          if (!presente) return false
          await setDefaultEndpoint(ep.id)

          // Solo se trasladan los flujos que quedaron en la salida de reserva.
          const salidas = await ejecutarAudio(["pactl", "list", "short", "sinks"]).catch(() => "")
          const reserva = [...salidas.matchAll(/^(\d+)\t([^\t\r\n]*)/gm)]
            .find(([, , salida]) => salida === actual)?.[1]
          if (vigente() && reserva !== undefined) {
            await moverFlujos("speaker", nombre, vigente, reserva).catch(() => {})
          }
          return true
        }),
      )
      protegerSalida = recuperacion.proteger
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
      // procesos concurrentes pueden terminar en cualquier orden. Gana el último *pedido*
      // que sirva: un HDMI recreado detrás de unos cascos no se los lleva por delante.
      const switchOnConnect = (tipo: TipoMezcla) => {
        let rafaga: AstalWp.Endpoint[] = []
        let timer: number | null = null

        // Se descarta antes de encolar: encolar anula la selección que esté en marcha.
        const elegirUltimo = async (altas: AstalWp.Endpoint[], pedido: number) => {
          for (const ep of altas.reverse()) {
            if (tipo === "speaker") {
              const nombre = await nombreNodo(ep)
              if (esSalidaDigital(nombre) || recuperacion.esReaparicion(nombre)) continue
            }
            if (esEndpointMuerto(infoEndpoint(ep))) continue
            if (pedido < (ultimaEleccion.get(tipo) ?? 0)) return
            ultimaEleccion.set(tipo, pedido)
            if (tipo === "speaker") recuperacion.proteger(ep)
            await encolarSeleccion(tipo, async () => {
              await setDefaultEndpoint(ep.id)
              return true
            })
            return
          }
        }

        return (ep: AstalWp.Endpoint) => {
          rafaga.push(ep)
          const pedido = ++ultimoPedido
          if (timer !== null) GLib.source_remove(timer)
          timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
            timer = null
            const altas = rafaga
            rafaga = []
            void elegirUltimo(altas, pedido)
            return GLib.SOURCE_REMOVE
          })
        }
      }
      const switchSpeaker = switchOnConnect("speaker")
      const switchMic = switchOnConnect("mic")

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
