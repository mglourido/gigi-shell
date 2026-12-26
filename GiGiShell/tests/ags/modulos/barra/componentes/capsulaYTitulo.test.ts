// Rayas de las cápsulas de la barra y título emergente propio (no es el tooltip de GTK).
import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, simular } from "../../../servicios/energia/_falsos.ts"

let ahoraMs = 10_000
const fuentes = new Map<number, { ms: number; f: () => unknown }>()
let n = 0
const abiertos: any[] = []
const controladores: any[] = []
class Controlador { senales: Record<string, () => void> = {}
  constructor() { controladores.push(this) } connect(s: string, f: () => void) { this.senales[s] = f } set_propagation_phase() {} }
class Label { label: string; constructor(p: { label: string }) { this.label = p.label } set_label(t: string) { this.label = t } }
class Popover { child: Label; abierto = false; suelto = false
  constructor(p: { child: Label }) { this.child = p.child; abiertos.push(this) }
  add_css_class() {} set_parent() {} popup() { this.abierto = true } popdown() { this.abierto = false } unparent() { this.suelto = true } }
simular({
  "gi://GLib": { default: { ...GLib, get_monotonic_time: () => ahoraMs * 1000,
    timeout_add: (_p: number, ms: number, f: () => unknown) => (fuentes.set(++n, { ms, f }), n),
    source_remove: (i: number) => fuentes.delete(i) } },
  "ags/gtk4": { Gtk: { StateFlags: { PRELIGHT: 2 }, Label, Popover, EventControllerMotion: Controlador, GestureClick: Controlador, PropagationPhase: {} } },
  "./anclaBarra": { colgarDeBarra: () => {} },
})
const base = "../../../../../ags/modulos/barra/componentes"
const capsula = await import(`${base}/indicadorCapsula.ts`)
const { tituloBarra } = await import(`${base}/tituloBarra.ts`)

function nodo(clases: string[] = []) {
  const w: any = { clases: new Set(clases), hijos: [] as any[], padre: null, mapeado: true, flags: 0, senales: {} as any,
    has_css_class: (c: string) => w.clases.has(c), add_css_class: (c: string) => w.clases.add(c),
    remove_css_class: (c: string) => w.clases.delete(c), connect: (s: string, f: () => void) => { w.senales[s] = f },
    get_first_child: () => w.hijos[0] ?? null, get_next_sibling: () => w.padre?.hijos[w.padre.hijos.indexOf(w) + 1] ?? null,
    get_parent: () => w.padre, get_mapped: () => w.mapeado, get_state_flags: () => w.flags, add_controller: () => {},
    poner: (h: any) => { h.padre = w; w.hijos.push(h); return h } }
  return w
}

test("la cápsula marca si hay indicadores y oculta la raya bajo el puntero", () => {
  const c = nodo(["bar-status-pair"]), caja = c.poner(nodo())
  const uno = caja.poner(nodo()), dos = caja.poner(nodo()), cierre = c.poner(nodo())
  capsula.registrarIndicadorCapsula(uno); capsula.registrarIndicadorCapsula(dos); capsula.registrarCierreCapsula(cierre)
  uno.senales.map()
  assert.deepEqual([c.clases.has("con-indicadores"), c.clases.has("raya-oculta")], [true, false])
  uno.flags = 2; uno.senales["state-flags-changed"]()
  assert.equal(c.clases.has("raya-oculta"), false, "solo importa el último visible")
  dos.flags = 2; dos.senales["state-flags-changed"]()
  assert.equal(c.clases.has("raya-oculta"), true)
  dos.flags = 0; cierre.flags = 2; cierre.senales["state-flags-changed"]()
  assert.equal(c.clases.has("raya-oculta"), true)
  cierre.flags = 0; uno.mapeado = dos.mapeado = false; dos.senales.unmap()
  assert.deepEqual([c.clases.has("con-indicadores"), c.clases.has("raya-oculta")], [false, false])
})

const esperar = () => { const [[i, x]] = [...fuentes]; fuentes.delete(i); x.f(); return x.ms }

test("el título tarda en salir, navega rápido entre vecinos y se cierra al salir o pulsar", () => {
  let texto = "Uno", cambiar: () => void = () => {}, bajas = 0
  const fuente = Object.assign(() => texto, { subscribe: (f: () => void) => ((cambiar = f), () => bajas++) })
  const w = nodo()
  tituloBarra(w, fuente)
  const [movimiento, clic] = controladores.slice(-2)
  movimiento.senales.enter()
  assert.equal(esperar(), 500)
  assert.deepEqual([abiertos.at(-1).abierto, abiertos.at(-1).child.label], [true, "Uno"])
  texto = "Dos"; cambiar()
  assert.equal(abiertos.at(-1).child.label, "Dos")
  movimiento.senales.leave()
  assert.deepEqual([abiertos.at(-1).abierto, abiertos.at(-1).suelto, bajas], [false, true, 1])
  movimiento.senales.enter()
  assert.equal(esperar(), 60)
  clic.senales.pressed(); movimiento.senales.enter()
  assert.deepEqual([abiertos.at(-1).abierto, fuentes.size], [false, 0], "tras pulsar no reaparece sin salir")
  movimiento.senales.leave(); ahoraMs += 1000; movimiento.senales.enter()
  assert.equal([...fuentes.values()][0].ms, 500)
  w.senales.unmap()
  assert.equal(fuentes.size, 0)
})

test("sin texto o sin mapear no sale nada; si el texto se vacía, se cierra", () => {
  let texto = "", cambiar: () => void = () => {}
  const w = nodo()
  tituloBarra(w, Object.assign(() => texto, { subscribe: (f: () => void) => ((cambiar = f), () => {}) }))
  const movimiento = controladores.at(-2)
  const antes = abiertos.length
  movimiento.senales.enter(); esperar()
  assert.equal(abiertos.length, antes)
  texto = "x"; movimiento.senales.enter(); esperar()
  texto = ""; cambiar()
  assert.equal(abiertos.at(-1).abierto, false)
})
