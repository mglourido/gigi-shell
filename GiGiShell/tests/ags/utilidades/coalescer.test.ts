import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, relojes, simular, vencer } from "../servicios/energia/_falsos.ts"

let limpiar: (() => void)[] = []
simular({
  "gi://GLib": { default: { ...GLib, PRIORITY_DEFAULT_IDLE: 0, idle_add: (p: number, fn: () => unknown) => GLib.timeout_add(p, 0, fn) } },
  "ags": {
    createRoot: (fn: (d: () => void) => void) => {
      const propias: (() => void)[] = []
      const fuera = limpiar
      limpiar = propias
      fn(() => propias.forEach((f) => f()))
      limpiar = fuera
    },
  },
})
const { crearReconstruccionCoalescida } = await import("../../../ags/utilidades/coalescer.ts")

test("N peticiones, una reconstrucción; la anterior se da de baja y cancelar no deja nada", () => {
  let pintadas = 0
  let bajas = 0
  const r = crearReconstruccionCoalescida(() => { pintadas++; limpiar.push(() => bajas++) })
  r.programar(); r.programar(); r.programar()
  vencer()
  assert.equal(pintadas, 1)
  r.programar()
  r.ahora()
  assert.deepEqual([pintadas, bajas, relojes.size], [2, 1, 0])
  r.programar()
  r.cancelar()
  assert.deepEqual([bajas, relojes.size], [2, 0])
})
