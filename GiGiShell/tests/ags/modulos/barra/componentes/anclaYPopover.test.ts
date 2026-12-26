// Popovers colgados de la barra: dónde se anclan y que la barra no se esconda mientras estén.
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../../../servicios/energia/_falsos.ts"

class Ventana {}
class Rect { x = 0; y = 0; width = 0; height = 0
  constructor(p: object) { Object.assign(this, p) }
  equal(o: Rect) { return this.x === o.x && this.y === o.y && this.width === o.width && this.height === o.height } }
const limpiezas: (() => void)[] = []
simular({
  "gi://Gdk": { default: { Rectangle: Rect } }, "gi://Graphene": { default: { Point: class {} } },
  "ags/gtk4": { Gtk: { PositionType: { BOTTOM: 1 }, Window: Ventana } },
  "../../ajustes/preferences": { barTopMargin: (a: number, b: number) => [a, b] },
  ags: { onCleanup: (f: () => void) => limpiezas.push(f) },
})
const base = "../../../../../ags/modulos/barra/componentes"
const ancla = await import(`${base}/anclaBarra.ts`)
const { crearControlPopoverAnclado } = await import(`${base}/controlPopoverAnclado.ts`)

function popover(nativo: object | null, y = 6) {
  const p = { pos: 0, offset: [0, 0], apunta: null as Rect | null, escrituras: 0,
    set_position(v: number) { p.pos = v }, set_offset(a: number, b: number) { p.offset = [a, b] },
    set_pointing_to(r: Rect | null) { p.apunta = r; p.escrituras++ }, get_pointing_to: () => [p.apunta !== null, p.apunta],
    get_parent: () => ({ get_native: () => nativo, get_width: () => 30, compute_point: () => [true, { y }] }) }
  return p
}

test("cuelga debajo de la barra entera, no del botón, y no reescribe lo mismo", () => {
  const p = popover(new Ventana())
  ancla.colgarDeBarra(p)
  ancla.colgarDeBarra(p)
  assert.deepEqual([p.pos, p.offset, p.escrituras], [1, [0, 3], 1])
  assert.deepEqual({ ...p.apunta }, { x: 0, y: -6, width: 30, height: 38 })
  assert.deepEqual(ancla.margenBajoBarra(), [41, 3])
})

test("dentro de otro popover no se toca el ancla", () => {
  const p = popover({})
  p.apunta = new Rect({})
  ancla.colgarDeBarra(p)
  assert.equal(p.apunta, null)
  const suelto = popover(null)
  ancla.colgarDeBarra(suelto)
  assert.equal(suelto.escrituras, 0)
})

test("abrir retiene la barra una vez; cerrar o desmontar la sueltan", () => {
  let retenciones = 0
  const cambios: boolean[] = []
  const c = crearControlPopoverAnclado({ retenerPorMenu: () => (retenciones++, () => retenciones--) } as any, (a: boolean) => cambios.push(a))
  c.abrir(); c.abrir()
  assert.deepEqual([retenciones, c.estaAbierto()], [1, true])
  c.cerrar(); c.cerrar()
  assert.deepEqual([retenciones, cambios], [0, [true, false]])
  c.establecer(true)
  limpiezas.forEach((f) => f())
  assert.deepEqual([retenciones, c.estaAbierto()], [0, false])
})
