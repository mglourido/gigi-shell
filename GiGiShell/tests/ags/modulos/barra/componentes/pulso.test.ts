// El latido de los indicadores sustituye a una animación CSS infinita: solo puede haber
// temporizador mientras algo visible lata, y nunca por encima del tope de fps.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, simular } from "../../../servicios/energia/_falsos.ts"

const fuentes = new Map<number, { ms: number; f: () => unknown }>()
let n = 0, ahoraUs = 0, tope = 30, avisarTope: () => void = () => {}, suscritosTope = 0
const limpiezas: (() => void)[] = []
const [barraVisible, verBarra] = createState(true)
simular({
  "gi://GLib": { default: { ...GLib, get_monotonic_time: () => ahoraUs,
    timeout_add: (_p: number, ms: number, f: () => unknown) => (fuentes.set(++n, { ms, f }), n),
    source_remove: (i: number) => fuentes.delete(i) } },
  "ags/gtk4": { Gtk: {} }, ags: { onCleanup: (f: () => void) => limpiezas.push(f) },
  "../../../estado/visibilidadBarra": { obtenerControlVisibilidadBarra: () => ({ visible: barraVisible }) },
  "../../../servicios/pantalla/fps": {
    suscribirTopeFps: (f: () => void) => (suscritosTope++, (avisarTope = f), () => suscritosTope--),
    topeFps: (max: number) => Math.min(max, tope),
  },
})
const { pulsar } = await import("../../../../../ags/modulos/barra/componentes/pulso.ts")

function widget() {
  const w: any = { opacidad: 1, senales: {} as Record<string, () => void>, mapeado: true,
    connect: (s: string, f: () => void) => ((w.senales[s] = f), s), disconnect: (s: string) => delete w.senales[s],
    get_mapped: () => w.mapeado, get_root: () => ({ gdkmonitor: {} }), set_opacity: (o: number) => { w.opacidad = o } }
  return w
}
const tic = (ms: number) => { ahoraUs = ms * 1000; [...fuentes.values()].forEach((x) => x.f()) }

test("late con un solo temporizador compartido, al tope de fps", () => {
  const a = widget(), b = widget()
  pulsar(a, "captura"); pulsar(b, "carga")
  assert.deepEqual([...fuentes.values()].map((x) => x.ms), [33])
  tic(1000)
  assert.equal(a.opacidad, 1)
  tic(1500)
  assert.ok(Math.abs(a.opacidad - 0.4) < 1e-9 && b.opacidad >= 0.25 && b.opacidad < 1)
  tope = 10; avisarTope()
  assert.deepEqual([...fuentes.values()].map((x) => x.ms), [100])
  tope = 30; avisarTope()
})

test("sin barra a la vista no hay temporizador y queda opaco", () => {
  verBarra(false)
  assert.deepEqual([fuentes.size, suscritosTope], [0, 0])
  verBarra(true)
  assert.equal(fuentes.size, 1)
})

test("al desmapear o destruir se para todo", () => {
  limpiezas.splice(0).forEach((f) => f())
  assert.deepEqual([fuentes.size, suscritosTope], [0, 0])
  const [activo, activar] = createState(false)
  const c = widget(); c.mapeado = false
  pulsar(c, "bateriaBaja", activo as any)
  assert.equal(fuentes.size, 0)
  c.senales.map()
  assert.equal(fuentes.size, 0, "inactivo no late")
  activar(true)
  assert.equal(fuentes.size, 1)
  tic(700)
  activar(false)
  assert.deepEqual([fuentes.size, c.opacidad], [0, 1])
  c.senales.unmap()
  activar(true)
  assert.equal(fuentes.size, 0, "desmapeado ya no escucha")
})
