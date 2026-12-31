// Dibujo propio de los deslizadores: la marca del 100 % y las ondas de progreso de Spotify.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular } from "../../../servicios/energia/_falsos.ts"

const areas: any[] = []
class Area {
  dibujar: any; redibujos = 0
  constructor() { areas.push(this) }
  set_content_height() {} set_draw_func(f: any) { this.dibujar = f }
  add_css_class() {} queue_draw() { this.redibujos++ }
}
const limpiezas: (() => void)[] = []
simular({
  "ags/gtk4": { Gtk: { DrawingArea: Area, Overlay: class { set_child() {} add_overlay() {} }, Align: {} } },
  ags: { onCleanup: (f: () => void) => limpiezas.push(f) },
  "gi://cairo": { default: { Operator: { COLOR_DODGE: 1, SCREEN: 2 } } },
})
const base = "../../../../../ags/modulos/ajustes-rapidos/componentes"
const conMarca = (await import(`${base}/../../../componentes/conMarcaEnPista.ts`)).default
const { pintarOndasProgreso } = await import(`${base}/ondasProgreso.ts`)

function lienzo() {
  const ops: [string, ...number[]][] = []
  const cr = new Proxy({}, { get: (_t, k: string) => (...a: number[]) => ops.push([k, ...a]) }) as any
  return { cr, ops, de: (n: string) => ops.filter((o) => o[0] === n) }
}
const marcaEn = (area: Area, ancho: number) => {
  const l = lienzo()
  area.dibujar({ get_color: () => ({ red: 1, green: 1, blue: 1, alpha: 1 }) }, l.cr, ancho, 20)
  return l.de("rectangle")[0]?.slice(1)
}

test("la marca cae donde el tirador tendría ese valor y no se sale", () => {
  conMarca({} as any, 0.5, { tirador: 10 })
  assert.deepEqual(marcaEn(areas.at(-1), 110), [54, 7, 2, 6])
  conMarca({} as any, 7); assert.equal(marcaEn(areas.at(-1), 110)![0], 104)
  conMarca({} as any, -3); assert.equal(marcaEn(areas.at(-1), 110)![0], 4)
})

test("una marca reactiva se redibuja, se oculta sin valor y se da de baja", () => {
  const [valor, poner] = createState<number | null>(null)
  conMarca({} as any, valor as any)
  const area = areas.at(-1)
  assert.equal(marcaEn(area, 100), undefined)
  poner(1)
  assert.deepEqual([area.redibujos, marcaEn(area, 100)![0]], [1, 94])
  limpiezas.at(-1)!(); poner(0.2)
  assert.equal(area.redibujos, 1)
})

const TONOS = Array.from({ length: 5 }, (_, i) => [i * 50, 0, 255]) as any

test("sin energía o sin recorrido no se pinta nada", () => {
  for (const [tramo, energia] of [[100, 0], [0, 1], [3, 1]]) {
    const l = lienzo()
    pintarOndasProgreso(l.cr, tramo, 10, 4, 1, energia, TONOS)
    assert.deepEqual(l.ops, [])
  }
})

test("las ondas quedan dentro del tramo, sobre la barra, y devuelven el contexto como estaba", () => {
  const l = lienzo()
  pintarOndasProgreso(l.cr, 120, 10, 4, 1.7, 1, TONOS)
  assert.equal(l.de("save").length, l.de("restore").length)
  for (const [, , , , , x, y] of l.de("curveTo")) assert.ok(x >= 0 && x <= 120.001 && y <= 10.5)
  assert.ok(l.de("setSourceRGBA").some((o) => o[1] === 200 / 255 && o[3] === 1), "usa los tonos en 0-1")
  const otro = lienzo()
  pintarOndasProgreso(otro.cr, 120, 10, 4, 2.1, 1, TONOS)
  assert.notDeepEqual(otro.de("curveTo"), l.de("curveTo"), "se mueve con el tiempo")
})
