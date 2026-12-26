// Región de entrada de las ventanas de pantalla completa: si sobra, el shell se traga clics de las
// apps; si falta, los paneles no responden.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { GLib, simular } from "../servicios/energia/_falsos.ts"

const idles: (() => void)[] = []
let regiones: any[] = []
simular({
  "gi://GLib": { default: { ...GLib, idle_add: (_p: number, f: () => void) => idles.push(f), source_remove: () => {} } },
  "gi://cairo": { default: { Region: class { rects: any[] = []; unionRectangle(r: any) { this.rects.push({ ...r }) } } } },
})
const { clipWindowInputToContent } = await import("../../../ags/utilidades/inputRegion.ts")

const caja = (x: number, y: number, width: number, height: number) => {
  const c = { x, y, width, height, visible: true, alCambiar: () => {},
    get_visible: () => c.visible, connect: (_s: string, f: () => void) => { c.alCambiar = f },
    compute_bounds: () => [true, { origin: { x: c.x, y: c.y }, size: { width: c.width, height: c.height } }] }
  return c
}
let ticks: (() => void)[] = []
function ventana() {
  const senales: Record<string, () => void> = {}
  const reloj: Record<string, () => void> = {}
  return {
    senales, reloj,
    connect: (s: string, f: () => void) => { senales[s] = f }, get_mapped: () => false,
    get_surface: () => ({ set_input_region: (r: any) => regiones.push(r.rects), get_width: () => 100, get_height: () => 50, connect: () => 1, disconnect: () => {} }),
    queue_draw: () => {}, add_tick_callback: (f: () => void) => ticks.push(f), remove_tick_callback: () => {},
    get_frame_clock: () => ({ connect: (s: string, f: () => void) => { reloj[s] = f; return 1 }, connect_after: (s: string, f: () => void) => { reloj[s] = f; return 1 }, disconnect: () => {} }),
  }
}
beforeEach(() => { regiones = []; ticks = []; idles.length = 0 })
const ultima = () => regiones.at(-1)

test("la región es la unión de los contenidos visibles, en píxeles enteros", () => {
  const a = caja(10.6, 2.2, 20.1, 5), b = caja(0, 0, 5, 5), vacia = caja(1, 1, 0, 9)
  const aplicar = clipWindowInputToContent(ventana(), [a, b, vacia])
  aplicar(true)
  assert.deepEqual(ultima(), [{ x: 10, y: 2, width: 21, height: 5 }, { x: 0, y: 0, width: 5, height: 5 }])
  b.visible = false
  aplicar(true)
  assert.equal(ultima().length, 1)
})

test("sin contenido conserva lo anterior salvo que se pida vaciar", () => {
  const a = caja(0, 0, 4, 4); a.visible = false
  clipWindowInputToContent(ventana(), a)(true)
  assert.equal(regiones.length, 0)
  clipWindowInputToContent(ventana(), a, { vaciarSinContenido: true })(true)
  assert.deepEqual(ultima(), [])
})

test("esquinas redondeadas: recorta las filas de arriba y abajo por igual y el radio se acota", () => {
  clipWindowInputToContent(ventana(), caja(0, 0, 40, 30), { radioEsquinas: () => 10 })(true)
  const filas = ultima()
  assert.equal(filas.length, 30)
  assert.ok(filas[0].x > filas[5].x && filas[0].width < 40)
  assert.deepEqual(filas[15], { x: 0, y: 15, width: 40, height: 1 })
  for (let i = 0; i < 30; i++) assert.deepEqual([filas[i].x, filas[i].width], [filas[29 - i].x, filas[29 - i].width])
  clipWindowInputToContent(ventana(), caja(0, 0, 40, 30), { radioEsquinas: 999 })(true)
  assert.equal(Math.min(...ultima().map((f: any) => f.x)), 0)
})

test("las curvas inferiores añaden una cola a cada lado, pegada al borde de abajo", () => {
  clipWindowInputToContent(ventana(), caja(20, 0, 10, 20), { radioCurvasInferioresLaterales: 8 })(true)
  const colas = ultima().slice(1)
  assert.ok(colas.length >= 2)
  for (const r of colas) {
    assert.ok(r.y >= 12 && r.y < 20)
    assert.ok(r.x + r.width === 20 || r.x === 30, "tocan el costado de la caja")
  }
})

test("sin «inmediato» espera al frame y aplica una sola vez", () => {
  const a = caja(0, 0, 4, 4)
  const aplicar = clipWindowInputToContent(ventana(), a)
  aplicar(); aplicar(); a.alCambiar()
  assert.deepEqual([ticks.length, regiones.length], [1, 0])
  ticks[0](); idles.splice(0).forEach((f) => f())
  assert.equal(regiones.length, 1)
})

test("superficie completa mientras se pida", () => {
  let completa = true
  const aplicar = clipWindowInputToContent(ventana(), caja(1, 1, 2, 2), { superficieCompletaMientras: () => completa })
  aplicar(true)
  assert.deepEqual(ultima(), [{ x: 0, y: 0, width: 100, height: 50 }])
  completa = false
  aplicar(true)
  assert.deepEqual(ultima(), [{ x: 1, y: 1, width: 2, height: 2 }])
})

test("al realizarse empieza vacía si se pide, y siguiendo la asignación solo reaplica si algo se mueve", () => {
  const win = ventana(), a = caja(0, 0, 4, 4)
  clipWindowInputToContent(win, () => [a], { vaciarAlMapear: true, seguirAsignacion: true })
  win.senales.realize()
  assert.deepEqual(ultima(), [])
  win.senales.map()
  win.reloj["after-paint"]()
  const tras = regiones.length
  assert.deepEqual(ultima(), [{ x: 0, y: 0, width: 4, height: 4 }])
  win.reloj["after-paint"]()
  assert.equal(regiones.length, tras)
  a.x = 7
  win.reloj["after-paint"]()
  assert.equal(ultima()[0].x, 7)
})
