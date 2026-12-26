// Recorte de la hoja de fotogramas: qué celda se pinta y dónde.
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../../servicios/energia/_falsos.ts"

class Punto { x: number; y: number; constructor(p: { x: number; y: number }) { this.x = p.x; this.y = p.y } }
class Rect { v: number[] = []; init(...v: number[]) { this.v = v; return this } }
simular({
  "ags/gtk4": { Gtk: { Widget: class {} } },
  "gi://GObject": { default: { registerClass: (c: unknown) => c } },
  "gi://Graphene": { default: { Point: Punto, Rect } },
  "gi://Gsk": { default: { ScalingFilter: { NEAREST: "vecino" } } },
})
const { LienzoLagarto, ladoCelda } = await import("../../../../ags/modulos/mascotas/LienzoLagarto.ts")

test("la celda ocupa un número entero de píxeles físicos, al menos uno", () => {
  for (const escala of [1, 1.25, 1.5, 2]) {
    const fisicos = ladoCelda(escala) * escala
    assert.ok(Math.abs(fisicos - Math.round(fisicos)) < 1e-9 && fisicos >= 1)
  }
  assert.equal(ladoCelda(1), 2)
  assert.equal(ladoCelda(0.1), 10)
})

test("recorta el fotograma pedido y lo voltea sobre el eje del cuerpo, sin suavizar", () => {
  const ops: unknown[][] = []
  const snapshot = new Proxy({}, { get: (_t, k: string) => (...a: any[]) => ops.push([k, ...a]) }) as any
  const lienzo = new (LienzoLagarto as any)()
  lienzo.vfunc_snapshot(snapshot)
  assert.deepEqual(ops, [], "sin dibujo no pinta")
  lienzo.dibujo = { hoja: { get_width: () => 40, get_height: () => 20 }, ancho: 10, alto: 5, fila: 2, columna: 3, celda: 2, centroX: 100, eje: 4, direccion: -1 }
  lienzo.vfunc_snapshot(snapshot)
  const de = (n: string) => ops.find((o) => o[0] === n)!.slice(1) as any[]
  assert.equal(de("translate")[0].x, 100)
  assert.deepEqual(de("scale"), [-1, 1])
  assert.deepEqual(de("push_clip")[0].v, [-8, 0, 20, 10])
  const [, filtro, destino] = de("append_scaled_texture")
  assert.deepEqual([filtro, destino.v], ["vecino", [-68, -20, 80, 40]])
  assert.equal(ops.filter((o) => o[0] === "save" || o[0] === "restore").length, 2)
})
