// Formularios del calendario sobre el panel: uno a la vez y sin dejar suscripciones colgando.
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../../servicios/energia/_falsos.ts"

let desechados = 0
const vaciados: unknown[] = []
simular({
  // Vaciarlo antes de soltar su ámbito haría que gnim desconectase señales que ya no están.
  "../../utilidades/vaciarWidget.ts": { vaciarArbol: (w: unknown) => vaciados.push([w, desechados]) },
  "ags/gtk4": { Gtk: { Align: { FILL: 1 } } },
  ags: { createRoot: (f: any) => f(() => desechados++) },
})
const { crearFormularioEnOverlay } = await import("../../../../ags/modulos/calendario/formularioEnOverlay.ts")

test("montar sustituye al anterior y desmontar lo deja todo como estaba", () => {
  const clases = new Set<string>(), puestos = new Set<object>()
  const widget = () => ({ set_hexpand() {}, set_vexpand() {}, set_halign() {}, set_valign() {} })
  const f = crearFormularioEnOverlay({
    add_overlay: (w: object) => puestos.add(w), remove_overlay: (w: object) => puestos.delete(w),
    get_child: () => ({ add_css_class: (c: string) => clases.add(c), remove_css_class: (c: string) => clases.delete(c) }),
  } as any)
  f.desmontar()
  const a = widget(), b = widget()
  f.montar(() => a as any)
  assert.deepEqual([[...puestos], [...clases], desechados], [[a], ["cal-desenfocado"], 0])
  f.montar(() => b as any)
  assert.deepEqual([[...puestos], desechados], [[b], 1])
  f.desmontar(); f.desmontar()
  assert.deepEqual([puestos.size, clases.size, desechados], [0, 0, 2])
  assert.deepEqual(vaciados, [[a, 1], [b, 2]], "cada formulario se vacía una vez, ya sin su ámbito")
})

test("un montaje fallido libera su ámbito y se puede intentar de nuevo", () => {
  const puestos = new Set<object>()
  const f = crearFormularioEnOverlay({
    add_overlay: (w: object) => puestos.add(w), remove_overlay: (w: object) => puestos.delete(w),
    get_child: () => ({ add_css_class() {}, remove_css_class() {} }),
  } as any)
  const antes = desechados
  assert.throws(() => f.montar(() => { throw new Error("formulario inválido") }))
  assert.equal(desechados, antes + 1)
  assert.equal(f.montado(), false)
  const widget = { set_hexpand() {}, set_vexpand() {}, set_halign() {}, set_valign() {} }
  f.montar(() => widget as any)
  assert.equal(f.montado(), true)
  assert.equal(puestos.has(widget), true)
  f.desmontar()
})
