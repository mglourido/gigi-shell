import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, relojes, simular, vencer } from "../../../../servicios/energia/_falsos.ts"

let pulsar: (g: unknown, n: number) => void = () => {}
const vaciados: unknown[] = []
simular({
  "../../../../utilidades/vaciarWidget": { vaciarArbol: (w: unknown) => vaciados.push(w) },
  "gi://GLib": { default: GLib },
  "ags/gtk4": { Gtk: { PropagationPhase: { CAPTURE: 1 }, GestureClick: class {
    set_button() {} connect(_s: string, f: any) { pulsar = f }
  } } },
})
const { activarDobleClic } = await import("../../../../../../ags/modulos/orion/components/shared/dobleClic.ts")
const { vaciarCaja, vaciarFlowBox } = await import("../../../../../../ags/modulos/orion/components/shared/gtkUtils.ts")

test("el doble clic actúa y se traga el clic simple que viene detrás, solo un rato", () => {
  let dobles = 0, permitido = true
  const consumir = activarDobleClic({ add_controller: () => {} } as any, () => dobles++, () => permitido)
  pulsar(null, 1)
  assert.deepEqual([dobles, consumir()], [0, false])
  pulsar(null, 2)
  assert.deepEqual([dobles, consumir(), consumir()], [1, true, false])
  pulsar(null, 2); vencer()
  assert.equal(consumir(), false)
  permitido = false
  pulsar(null, 2)
  assert.equal(dobles, 2)
  relojes.clear()
})

test("vaciar quita y vacía todos los hijos menos el que se conserva", () => {
  const hijos = ["a", "b", "c"].map((n) => ({ n, get_next_sibling: (): any => null }))
  hijos.forEach((h, i) => { h.get_next_sibling = () => hijos[i + 1] ?? null })
  const quitados: string[] = []
  vaciarCaja({ get_first_child: () => hijos[0], remove: (h: any) => quitados.push(h.n) } as any, hijos[1] as any)
  assert.deepEqual(quitados, ["a", "c"])
  assert.deepEqual(vaciados.splice(0), [hijos[0], hijos[2]])
  const flow = [1, 2, 3]
  vaciarFlowBox({ get_child_at_index: () => flow[0] ?? null, remove: () => flow.shift() } as any)
  assert.deepEqual(flow, [])
  assert.deepEqual(vaciados, [1, 2, 3])
})
