// Tic al minuto de pared y realineación al volver de una suspensión (con reanudacion.ts real).
import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, createState, simular } from "../energia/_falsos.ts"

let ahora = { s: 30, us: 500_000 }
const pendientes = new Map<number, { ms: number, fn: () => unknown }>()
let id = 0
let prepararSuspension: (...a: any[]) => void
simular({
  "gi://GLib": { default: {
    ...GLib,
    DateTime: { new_now_local: () => ({ get_second: () => ahora.s, get_microsecond: () => ahora.us }) },
    timeout_add: (_p: number, ms: number, fn: () => unknown) => { pendientes.set(++id, { ms, fn }); return id },
    source_remove: (i: number) => pendientes.delete(i),
  } },
  "gi://Gio": { default: {
    BusType: { SYSTEM: 0 }, DBusSignalFlags: { NONE: 0 },
    bus_get_sync: () => ({ signal_subscribe: (...a: any[]) => { prepararSuspension = a.at(-1) } }),
  } },
  "ags": { createState },
})
const { ticReloj } = await import("../../../../ags/servicios/sistema/reloj.ts")
const { alReanudar } = await import("../../../../ags/servicios/sistema/reanudacion.ts")
const avisarSuspension = (durmiendo: boolean) =>
  prepararSuspension(null, null, null, null, null, { deep_unpack: () => [durmiendo] })
const vencer = () => {
  for (const [i, t] of [...pendientes]) if (t.fn() !== true && pendientes.get(i) === t) pendientes.delete(i)
}
const plazos = () => [...pendientes.values()].map((t) => t.ms)

test("el primer tic cae en el cambio de minuto y luego cada 60 s", () => {
  assert.deepEqual(plazos(), [29_500])
  vencer()
  assert.equal(ticReloj.get(), 1)
  assert.deepEqual(plazos(), [60_000])
})

test("al despertar (no al dormir) hay tic inmediato y se realinea sin dejar el timer viejo", () => {
  avisarSuspension(true)
  assert.equal(ticReloj.get(), 1)
  ahora = { s: 45, us: 0 }
  avisarSuspension(false)
  assert.equal(ticReloj.get(), 2)
  assert.deepEqual(plazos(), [15_000])
})

test("una escucha que lanza no impide las siguientes", () => {
  let llamada = 0
  alReanudar(() => { throw new Error("rota") })
  alReanudar(() => { llamada++ })
  avisarSuspension(false)
  assert.equal(llamada, 1)
})
