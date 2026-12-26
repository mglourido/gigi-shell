// Qué stream captura cava: el de Spotify que de verdad suena, con la ganancia que PipeWire aplica
// a las muestras. Si nada suena, `null` (la onda pasa a simulada) y sin señales colgadas.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular } from "../energia/_falsos.ts"

class Emisor {
  senales = new Map<number, [string, (...a: any[]) => void]>()
  siguiente = 1
  connect(n: string, f: (...a: any[]) => void) { this.senales.set(this.siguiente, [n, f]); return this.siguiente++ }
  disconnect(id: number) { this.senales.delete(id) }
  emitir(n: string, ...a: any[]) { for (const [s, f] of [...this.senales.values()]) if (s === n) f(this, ...a) }
}
const RUNNING = 3, CREATING = 1, PARADO = 2
const altavoz = Object.assign(new Emisor(), { mute: false, volume: 1 })
const stream = (serial: number, extra: object = {}) => Object.assign(new Emisor(), {
  serial, state: RUNNING, volume: 0.5, mute: false, spotify: true, get_target_endpoint: () => altavoz, ...extra,
})
let streams: any[] = []
const audio = Object.assign(new Emisor(), { get_streams: () => streams, get_default_speaker: () => altavoz })
const wp = Object.assign(new Emisor(), { audio, scale: 1 })
const [estadoSpotify, ponerEstado] = createState<any>(null)
simular({
  "gi://AstalWp": { default: { get_default: () => wp, NodeState: { RUNNING, CREATING }, Scale: { LINEAR: 0, CUBIC: 1 } } },
  "./mpris": { estadoSpotify },
  "./presetsApps": { propsDeStream: (s: any) => s },
  "./streamDeReproductor": { streamEsDeReproductor: (p: any) => p.spotify },
})
const { observarFuenteEspectroSpotify } = await import("../../../../ags/servicios/multimedia/fuenteEspectroSpotify.ts")
const seriales: (number | null)[] = []
const ganancias: number[] = []

test("elige el stream que suena, sigue sus cambios y suelta todo al cerrar", () => {
  streams = [stream(9, { spotify: false }), stream(11, { state: PARADO }), stream(12)]
  const cerrar = observarFuenteEspectroSpotify((s) => seriales.push(s), (g) => ganancias.push(g))
  assert.deepEqual(seriales, [], "sin reproducción no se captura")
  ponerEstado({ reproduciendo: true, reproductor: {} })
  assert.deepEqual([seriales, ganancias], [[12], [0.125]])

  const otro = stream(13, { state: CREATING })
  streams.push(otro); audio.emitir("stream-added", otro)
  assert.deepEqual(seriales, [12], "no salta a otro stream mientras el actual sirva")

  streams[2].volume = 1; streams[2].emitir("notify", { name: "volume" })
  assert.deepEqual(ganancias, [0.125, 1])
  altavoz.mute = true; altavoz.emitir("notify", { name: "mute" })
  assert.deepEqual([seriales.at(-1), ganancias.at(-1)], [null, 0])
  altavoz.mute = false; altavoz.emitir("notify", { name: "mute" })
  assert.equal(seriales.at(-1), 12)

  const viejo = streams[2]
  audio.emitir("stream-removed", viejo) // Astal aún lo lista al avisar
  assert.equal(seriales.at(-1), 13)

  cerrar(); cerrar()
  const colgadas = [audio, altavoz, wp, viejo, otro].map((e) => e.senales.size)
  assert.deepEqual(colgadas, [0, 0, 0, 0, 0])
  const n = seriales.length
  ponerEstado({ reproduciendo: false, reproductor: {} })
  assert.equal(seriales.length, n)
})

test("escala lineal y stream silenciado", () => {
  wp.scale = 0; seriales.length = 0; ganancias.length = 0
  streams = [stream(20, { volume: 0.5 })]
  ponerEstado({ reproduciendo: true, reproductor: {} })
  const cerrar = observarFuenteEspectroSpotify((s) => seriales.push(s), (g) => ganancias.push(g))
  assert.deepEqual([seriales, ganancias], [[20], [0.5]])
  streams[0].mute = true; streams[0].emitir("notify", { name: "mute" })
  assert.equal(seriales.at(-1), null)
  cerrar()
})
