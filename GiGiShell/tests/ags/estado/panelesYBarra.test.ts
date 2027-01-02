// Coordinación entre barra y paneles: quién retiene la barra visible y el relevo entre paneles.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, relojes, simular } from "../servicios/energia/_falsos.ts"

const idles = new Map<number, () => unknown>()
const techos = new Map<number, () => unknown>()
let n = 0
simular({
  ags: { createState },
  "gi://GLib": { default: {
    ...GLib,
    idle_add: (_p: number, f: () => unknown) => (idles.set(++n, f), n),
    timeout_add: (_p: number, ms: number, f: () => unknown) => (assert.equal(ms, 160), techos.set(++n, f), n),
    source_remove: (i: number) => { idles.delete(i); techos.delete(i) },
  } },
})
const barra = await import("../../../ags/estado/visibilidadBarra.ts")
const relevo = await import("../../../ags/estado/relevoPaneles.ts")
const qs = await import("../../../ags/estado/movimientoQuickSettings.ts")
const correr = (m: Map<number, () => unknown>) => { for (const [i, f] of [...m]) { m.delete(i); f() } }

test("estado de barra por monitor; los menús la retienen hasta que se cierran todos", () => {
  const monitor = {}
  const c = barra.obtenerControlVisibilidadBarra(monitor)
  assert.equal(barra.obtenerControlVisibilidadBarra(monitor), c)
  assert.notEqual(barra.obtenerControlVisibilidadBarra({}), c)
  assert.deepEqual([c.visible.get(), c.refrescar.get(), c.menuAbierto.get(), c.congelada.get()], [true, true, false, false])
  const uno = c.retenerPorMenu(), dos = c.retenerPorMenu()
  uno(); uno()
  assert.equal(c.menuAbierto.get(), true)
  dos()
  assert.equal(c.menuAbierto.get(), false)
  c.fijarVisible(false); c.fijarCongelada(true)
  assert.deepEqual([c.visible.get(), c.congelada.get()], [false, true])
})

test("una retención fallida no impide abrir y soltar otro menú", () => {
  const c = barra.obtenerControlVisibilidadBarra({})
  const baja = c.menuAbierto.subscribe(() => {
    if (c.menuAbierto.get()) throw new Error("falló el observador")
  })
  assert.throws(() => c.retenerPorMenu())
  baja()
  assert.equal(c.menuAbierto.get(), false)
  const soltar = c.retenerPorMenu()
  assert.equal(c.menuAbierto.get(), true)
  soltar()
  assert.equal(c.menuAbierto.get(), false)
})

test("sin nadie preparándose, el panel sale en el siguiente hueco", () => {
  let salidas = 0
  relevo.trasPreparacion(() => salidas++)
  assert.equal(salidas, 0)
  correr(idles)
  assert.deepEqual([salidas, techos.size], [1, 0])
})

test("espera al que se prepara, con tope, y se puede cancelar", () => {
  let salidas: string[] = []
  const listo = relevo.iniciarPreparacion(), otro = relevo.iniciarPreparacion()
  relevo.trasPreparacion(() => salidas.push("a"))
  const cancelar = relevo.trasPreparacion(() => salidas.push("b"))
  correr(idles)
  cancelar()
  assert.equal(techos.size, 1)
  listo(); listo()
  assert.deepEqual(salidas, [])
  otro()
  assert.deepEqual([salidas, techos.size], [["a"], 0])

  salidas = []
  const nunca = relevo.iniciarPreparacion()
  relevo.trasPreparacion(() => salidas.push("c"))
  correr(idles); correr(techos)
  assert.deepEqual(salidas, ["c"])
  nunca()
  assert.deepEqual(salidas, ["c"])
})

test("movimiento de Quick Settings compartido por monitor", () => {
  const monitor = {}
  qs.obtenerMovimientoQuickSettings(monitor).fijarMovimiento({ tipo: "entrada", alto: 3, inicioUs: 1 })
  assert.equal(qs.obtenerMovimientoQuickSettings(monitor).movimiento.get()?.alto, 3)
  assert.equal(qs.obtenerMovimientoQuickSettings({}).movimiento.get(), null)
})
