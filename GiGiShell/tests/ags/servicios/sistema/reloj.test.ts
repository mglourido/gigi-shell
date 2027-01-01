// Tic al minuto de pared y realineación al volver de una suspensión (con reanudacion.ts real).
import { mock, test } from "node:test"
import assert from "node:assert/strict"
import { GLib, createState, simular } from "../energia/_falsos.ts"

let ahora = 30_500
mock.method(Date, "now", () => ahora)
const pendientes = new Map<number, { ms: number, fn: () => unknown }>()
let id = 0
let prepararSuspension: (...a: any[]) => void
simular({
  "gi://GLib": { default: {
    ...GLib,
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
const { notificarCambioReloj } = await import("../../../../ags/servicios/sistema/cambiosReloj.ts")
const avisarSuspension = (durmiendo: boolean) =>
  prepararSuspension(null, null, null, null, null, { deep_unpack: () => [durmiendo] })
const vencer = () => {
  for (const [i, t] of [...pendientes]) {
    pendientes.delete(i)
    t.fn()
  }
}
const plazos = () => [...pendientes.values()].map((t) => t.ms)

test("cada tic cae en el cambio de minuto y corrige la fase tras un cambio externo", () => {
  assert.deepEqual(plazos(), [29_500])
  ahora = 60_000
  vencer()
  assert.equal(ticReloj.get(), 1)
  assert.deepEqual(plazos(), [60_000])
  ahora = 137_000
  vencer()
  assert.equal(ticReloj.get(), 2)
  assert.deepEqual(plazos(), [43_000])
})

test("al despertar (no al dormir) hay tic inmediato y se realinea sin dejar el timer viejo", () => {
  avisarSuspension(true)
  assert.equal(ticReloj.get(), 2)
  ahora = 165_000
  avisarSuspension(false)
  assert.equal(ticReloj.get(), 3)
  assert.deepEqual(plazos(), [15_000])
})

test("un ajuste desde el shell refresca y reemplaza la espera inmediatamente", () => {
  ahora = 30_000
  notificarCambioReloj()
  assert.equal(ticReloj.get(), 4)
  assert.deepEqual(plazos(), [30_000])
})

test("una escucha que lanza no impide las siguientes", () => {
  let llamada = 0
  alReanudar(() => { throw new Error("rota") })
  alReanudar(() => { llamada++ })
  avisarSuspension(false)
  assert.equal(llamada, 1)
})
