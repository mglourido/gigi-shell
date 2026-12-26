// Iniciales y glifos centrados por la tinta, no por la caja de la fuente.
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../servicios/energia/_falsos.ts"

let redibujos = 0, pintar: any, layoutDe = ""
const pintado: number[][] = []
class Area {
  set_draw_func(f: any) { pintar = f } queue_draw() { redibujos++ }
  get_color() { return { red: 1, green: 0, blue: 0, alpha: 1 } }
  create_pango_layout(t: string) { layoutDe = t; return { get_extents: () => [{ x: 2048, y: -1024, width: 10240, height: 8192 }] } }
}
simular({
  "ags/gtk4": { Gtk: { DrawingArea: Area, Align: {} } },
  "gi://Pango": { default: { SCALE: 1024 } },
  "gi://PangoCairo": { default: { show_layout: () => {} } },
})
const Texto = (await import("../../../ags/componentes/TextoCentradoPorTinta.ts")).default

test("centra el rectángulo de tinta a píxel entero y repinta solo si cambia el texto", () => {
  const area = Texto({ texto: "AB" })
  pintar(area, { setSourceRGBA: () => {}, moveTo: (x: number, y: number) => pintado.push([x, y]) }, 28, 28)
  assert.deepEqual([layoutDe, pintado], ["AB", [[7, 11]]])
  area.texto = "AB"
  assert.equal(redibujos, 0)
  area.texto = "C"
  assert.deepEqual([redibujos, area.texto], [1, "C"])
})
