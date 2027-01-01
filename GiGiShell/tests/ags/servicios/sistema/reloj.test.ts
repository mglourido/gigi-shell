// Tic al minuto de pared y realineación al volver de una suspensión (con reanudacion.ts real).
import { mock, test } from "node:test"
import assert from "node:assert/strict"
import { GLib, createState, simular } from "../energia/_falsos.ts"

let ahora = 30_500
mock.method(Date, "now", () => ahora)
const pendientes = new Map<number, { ms: number, fn: () => unknown }>()
let id = 0
let prepararSuspension: (...a: any[]) => void
let limpiezas = 0
let suspendidoMs = 0
simular({
  "gi://GLib": { default: {
    ...GLib,
    get_monotonic_time: () => 0,
    file_get_contents: () => [true, new TextEncoder().encode(`${1000 + suspendidoMs / 1000} 0`)],
    timeout_add: (_p: number, ms: number, fn: () => unknown) => { pendientes.set(++id, { ms, fn }); return id },
    source_remove: (i: number) => pendientes.delete(i),
  } },
  "gi://Gio": { default: {
    BusType: { SYSTEM: 0 }, DBusSignalFlags: { NONE: 0 },
    bus_get_sync: () => ({ signal_subscribe: (...a: any[]) => { prepararSuspension = a.at(-1) } }),
  } },
  "ags": { createState },
  system: { default: { clearDateCaches: () => { limpiezas++ } } },
})
const { ticReloj } = await import("../../../../ags/servicios/sistema/reloj.ts")
const { alReanudar } = await import("../../../../ags/servicios/sistema/reanudacion.ts")
const { notificarCambioReloj } = await import("../../../../ags/servicios/sistema/cambiosReloj.ts")
const { actualizarTiempoSuspendido, tiempoTranscurridoMs } = await import("../../../../ags/servicios/sistema/tiempoTranscurrido.ts")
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

test("cada tic llega con la zona horaria de Date refrescada y la suspensión ya contada", () => {
  actualizarTiempoSuspendido()
  const vistos: number[][] = []
  const baja = ticReloj.subscribe(() => vistos.push([limpiezas, tiempoTranscurridoMs()])) as unknown as () => void
  const antes = limpiezas
  suspendidoMs = 600_000
  avisarSuspension(false)
  notificarCambioReloj()
  baja?.()
  assert.deepEqual(vistos, [[antes + 1, 600_000], [antes + 2, 600_000]])
})

test("una escucha que lanza no impide las siguientes", () => {
  let llamada = 0
  alReanudar(() => { throw new Error("rota") })
  alReanudar(() => { llamada++ })
  avisarSuspension(false)
  assert.equal(llamada, 1)
})
