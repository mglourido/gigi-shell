// Deslizador de volumen de la app en Orion: a qué streams escribe, qué preset guarda y cuándo
// suelta las señales. Los widgets son dobles: solo importa lo que se conecta y se escribe.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, simular } from "../../../../../servicios/energia/_falsos.ts"

const widgets: any[] = []
class W {
  senales = new Map<string, any>(); valor = 0; opacity = 1; label = ""; can_target = false
  constructor(props: object = {}) { Object.assign(this, props); widgets.push(this) }
  connect(s: string, f: any) { this.senales.set(s, f); return 1 }
  set_value(v: number) { this.valor = v; this.senales.get("value-changed")?.() }
  get_value() { return this.valor }
  set_opacity(o: number) { this.opacity = o }
  get_width() { return 100 } get_height() { return 10 }
  set_range() {} set_increments() {} set_child() {} set_parent() {} unparent() {} append() {}
  add_controller() {} set_propagation_phase() {} popup() {} popdown() {} set_pointing_to() {}
}
class Scale extends W {} class Popover extends W {} class Label extends W {} class Box extends W {}
class Legacy extends W {}
const [orionVisible, setVisible] = createState(false)
const [audioPresets, setAudioPresets] = createState<Record<string, number>>({ previo: 1 })
const escrituras: [string, number][] = []
const guardados: unknown[] = []
const vaciados: unknown[] = []
const oyentes = new Map<string, () => void>()
const stream = (id: string, volume: number): any => ({
  id, volume, senal: null, fuera: false,
  connect(s: string, f: () => void) { if (s === "notify::volume") this.senal = f; return 7 }, disconnect() { this.fuera = true },
})
let streams = [stream("uno", 0.3), stream("dos", 0.9), stream("ajeno", 0.1)]
const limpiezas: (() => void)[] = []
let suscritos = 0
const suscribir = orionVisible.subscribe
orionVisible.subscribe = (f: () => void) => { suscritos++; const baja = suscribir(f); return () => { suscritos--; return baja() } }
simular({
  ags: { onCleanup: (f: () => void) => limpiezas.push(f) },
  "ags/gtk4": {
    Gtk: { Scale, Popover, Label, Box, EventControllerLegacy: Legacy, Orientation: {}, Align: {}, PositionType: {}, PropagationPhase: {} },
    Gdk: { EventType: { BUTTON_PRESS: 1, TOUCH_BEGIN: 2, BUTTON_RELEASE: 3, TOUCH_END: 4, TOUCH_CANCEL: 5 }, Rectangle: class {} },
  },
  "gi://GLib": { default: GLib },
  "gi://AstalWp": { default: { get_default: () => ({ audio: {
    get_streams: () => streams, connect: (s: string, f: () => void) => (oyentes.set(s, f), oyentes.size),
    disconnect: () => oyentes.clear(),
  } }) } },
  "../../../../../componentes/TextoCentradoPorTinta": { default: () => ({ texto: "" }) },
  "../../../../ajustes-rapidos/componentes/conMarcaEnPista": { default: (w: unknown) => w },
  "../../../state": { orionVisible },
  "../../../../../utilidades/vaciarWidget": { vaciarArbol: (w: unknown) => vaciados.push(w) },
  "../../../../../servicios/multimedia/presetsApps": {
    propsDeStream: (s: any) => s.id, nombreDeProps: (p: string) => p, clavePreset: (t: string, n: string) => `${t}:${n}`,
    audioPresets, setAudioPresets, guardarAudioPresets: (p: unknown) => guardados.push(p),
  },
  "../../../../../servicios/multimedia/escrituraVolumen": { fijarVolumenEndpoint: (s: any, v: number) => escrituras.push([s.id, v]) },
  "../../../../../servicios/multimedia/volumenAmplificado": { VOLUMEN_MAX: 1.5, ajustarVolumen: (v: number) => Math.min(v, 1.5) },
})
let ahora = 1_000_000
Date.now = () => ahora
const { crearVolumenApp } = await import("../../../../../../../ags/modulos/orion/components/sections/home/volumenApp.ts")
const vol = crearVolumenApp((s) => s.filter((x) => x.id !== "ajeno"))
const escala = widgets.find((w) => w instanceof Scale)
const controlador = widgets.find((w) => w instanceof Legacy)
const pulsar = (tipo: number) => controlador.senales.get("event")(null, { get_event_type: () => tipo })

test("oculto con el panel cerrado; abierto refleja el primer stream sin escribir", () => {
  vol.enlazar()
  assert.equal((vol.fila as any).opacity, 0)
  setVisible(true); vol.enlazar()
  assert.deepEqual([(vol.fila as any).opacity, (vol.fila as any).can_target, escala.valor], [1, true, 0.3])
  assert.deepEqual([escrituras, guardados], [[], []])
})

test("mover escribe en todos los streams de la app y guarda su preset", () => {
  escala.set_value(0.5)
  assert.deepEqual(escrituras, [["uno", 0.5], ["dos", 0.5]])
  assert.deepEqual(guardados.at(-1), { previo: 1, "speaker:uno": 0.5 })
})

test("ignora el eco de lo escrito y, mientras se arrastra, lo de fuera", () => {
  streams[0].volume = 0.8; streams[0].senal()
  assert.equal(escala.valor, 0.5)
  ahora += 500; streams[0].senal()
  assert.equal(escala.valor, 0.8)
  pulsar(1)
  let soltado = 0
  vol.alSoltar(() => soltado++)
  streams[0].volume = 0.2; streams[0].senal()
  assert.deepEqual([vol.arrastrando(), escala.valor], [true, 0.8])
  pulsar(3); pulsar(3)
  assert.deepEqual([vol.arrastrando(), escala.valor, soltado], [false, 0.2, 1])
})

test("ocultarse a medio arrastre suelta la guarda", () => {
  pulsar(1)
  assert.equal(vol.arrastrando(), true)
  escala.senales.get("unmap")()
  assert.equal(vol.arrastrando(), false)
})

test("sin streams se oculta; al cerrar suelta todas las señales", () => {
  const antes = streams
  streams = [stream("ajeno", 1)]
  setVisible(false); setVisible(true)
  oyentes.get("stream-removed")!()
  assert.equal((vol.fila as any).opacity, 0)
  assert.equal(antes[0].fuera, true)
  streams = antes
  oyentes.get("stream-added")!()
  setVisible(false)
  assert.equal(oyentes.size, 0)
  escrituras.length = 0
  escala.set_value(0.7)
  assert.deepEqual(escrituras, [])
})

test("al irse su monitor con el panel abierto suelta el panel, las señales, el stream y el globo", () => {
  streams = [stream("cuatro", 0.4)]
  const antes = suscritos
  limpiezas.length = 0
  const otro = crearVolumenApp((s) => s)
  setVisible(false)
  setVisible(true)
  otro.enlazar()
  assert.ok(oyentes.size > 0)
  let sueltos = 0
  widgets.filter((w) => w instanceof Popover).at(-1).unparent = () => { sueltos++ }
  for (const limpiar of limpiezas) limpiar()
  assert.equal(sueltos, 1)
  assert.equal(suscritos, antes)
  assert.equal(oyentes.size, 0)
  assert.equal(streams[0].fuera, true)
  assert.deepEqual(vaciados, [otro.fila], "descolgada de su tarjeta, nadie más la libera")
})
