// La lista de fondos solo tiene cargadas las imágenes de alrededor de lo que se ve.
import assert from "node:assert/strict"
import test from "node:test"
import { emitir, limpiezas, widget } from "../../../_gtk.ts"
import { cargarTsx, GLib, sinAgs } from "../../../_tsx.ts"

const puestas = new Set<string>()
let pedidas: string[] = []
let entregar: (() => void)[] = []
let ultimo = ""
const enEspera = new Map<number, () => unknown>()
GLib.idle_add = (_p: number, fn: () => unknown) => { enEspera.set(enEspera.size + 1, fn); return enEspera.size }
GLib.source_remove = (id: number) => enEspera.delete(id)
const reposo = () => { const fns = [...enEspera.values()]; enEspera.clear(); fns.forEach((f) => f()) }
const llegan = () => { const fns = entregar; entregar = []; fns.forEach((f) => f()) }

const m: any = sinAgs ? null : await cargarTsx("ags/modulos/ajustes/wallpapers/miniaturasEnVista.ts", { dobles: {
  "ags/modulos/orion/components/sections/rice/comunes": {
    marcoMiniatura: () => {
      const ruta = ultimo
      return { caja: widget("marco"), poner: () => puestas.add(ruta), quitar: () => puestas.delete(ruta) }
    },
  },
  "ags/modulos/orion/services/wallpaperThumbs": {
    loadThumbnails: (rutas: string[], alLlegar: (r: string, t: unknown) => void, o: any) => {
      assert.equal(o.podar, false, "podar borraría las miniaturas de los demás fondos")
      pedidas.push(...rutas)
      entregar.push(() => rutas.forEach((r) => alLlegar(r, {})))
    },
  },
} })

const RUTAS = Array.from({ length: 90 }, (_, i) => `/f/${i}.png`)
function montar() {
  puestas.clear(); pedidas = []; entregar = []; limpiezas.length = 0; enEspera.clear()
  const ajuste = widget("ajuste", { value: 0, page_size: 0, upper: 0 })
  const v = m.crearMiniaturasEnVista(() => RUTAS, 96, 54, "x")
  v.seguir({ get_vadjustment: () => ajuste })
  for (const r of RUTAS) { ultimo = r; v.miniatura(r) }
  reposo()
  assert.deepEqual(pedidas, [], "sin tamaño repartido no se carga nada")
  ajuste.set_page_size(335); ajuste.set_upper(90 * 67)
  emitir(ajuste, "changed"); reposo(); llegan()
  return { ajuste, ir: (fila: number) => { ajuste.set_value(fila * 67); emitir(ajuste, "value-changed"); reposo() } }
}

test("al abrir solo se cargan las primeras, y al desplazar se sueltan las que quedan lejos", { skip: sinAgs }, () => {
  const { ir } = montar()
  assert.deepEqual([...puestas], RUTAS.slice(0, 10))
  for (let f = 0; f <= 85; f += 5) { ir(f); llegan(); assert.ok(puestas.size <= 16, `fila ${f}: ${puestas.size}`) }
  assert.deepEqual([...puestas].sort(), RUTAS.slice(80).sort())
  ir(0); llegan()
  assert.ok(puestas.has(RUTAS[0]), "al volver, la imagen vuelve")
})

test("lo ya cargado no se vuelve a pedir, y lo que llega tarde y ya no toca no se pone", { skip: sinAgs }, () => {
  const { ir } = montar()
  pedidas = []
  ir(1)
  assert.deepEqual(pedidas, [RUTAS[10]])
  ir(60)
  llegan()
  assert.ok(!puestas.has(RUTAS[10]))
  assert.ok(puestas.has(RUTAS[60]))
})

test("al cerrar la sección se suelta todo, también lo que estaba en camino", { skip: sinAgs }, () => {
  const { ajuste, ir } = montar()
  ir(40)
  emitir(ajuste, "value-changed")
  for (const f of limpiezas.splice(0)) f()
  reposo(); llegan()
  assert.equal(puestas.size, 0)
})
