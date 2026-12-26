// Limpieza del historial: un solo temporizador apuntado a la siguiente caducidad.
import test from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, simular } from "../../../servicios/energia/_falsos.ts"
import { keepAfterBoot, SEVEN_DAYS_MS } from "../../../../../ags/modulos/notificaciones/cleanup/partitions.ts"
import { parseBtime } from "../../../../../ags/modulos/notificaciones/cleanup/btime.ts"

let ahora = 1_000_000_000
Date.now = () => ahora

const relojes = new Map<number, { ms: number; fn: () => unknown }>()
let siguiente = 1
const [notifications, setNotifications] = createState<any[]>([])
const [suspendido, setSuspendido] = createState(false)
let arranque = false

simular({
  "gi://GLib": { default: {
    ...GLib,
    timeout_add: (_p: number, ms: number, fn: () => unknown) => { relojes.set(siguiente, { ms, fn }); return siguiente++ },
    source_remove: (id: number) => relojes.delete(id),
  } },
  "../store.ts": { notifications, replaceNotifications: setNotifications },
  "./bootDetect.ts": { isNewBoot: () => arranque },
  "../../../servicios/energia/powerState.ts": { notifProcessingSuspended: suspendido },
})
console.log = () => {}

const motor = await import("../../../../../ags/modulos/notificaciones/cleanup/cleanupEngine.ts")

const aviso = (id: number, meta: Record<string, unknown> = {}, edad = 0) =>
  ({ id, timestamp: ahora - edad, meta: { lifetime: "persistent", ...meta } })
const ids = () => notifications.get().map((n) => n.id)
const unico = () => { assert.equal(relojes.size, 1); return [...relojes.values()][0] }
const disparar = () => { const [[id, r]] = relojes; relojes.delete(id); ahora += r.ms; r.fn() }

test("al arrancar el equipo se van las de «limpiar al reiniciar», las caducadas y las viejas", () => {
  const meta = (m: Record<string, unknown>) => ({ timestamp: ahora, meta: { lifetime: "persistent", ...m } }) as any
  assert.equal(keepAfterBoot(meta({ clearOnBoot: true }), ahora), false)
  assert.equal(keepAfterBoot(meta({ lifetime: "timed", expiresAt: ahora }), ahora), false)
  assert.equal(keepAfterBoot(meta({}), ahora + SEVEN_DAYS_MS), false)
  assert.equal(keepAfterBoot(meta({}), ahora), true)
  assert.equal(parseBtime("cpu 1 2\nbtime 1700000000\n"), 1700000000)
  assert.equal(parseBtime("cpu 1 2\n"), null)
})

test("sin notificaciones no hay temporizador; con ellas caducan a su hora", () => {
  arranque = true
  setNotifications([aviso(1, { clearOnBoot: true }), aviso(2, {}, SEVEN_DAYS_MS)])
  motor.startCleanupEngine()
  assert.deepEqual([ids(), relojes.size], [[], 0])

  setNotifications([aviso(3, { lifetime: "timed", expiresAt: ahora + 5000 }), aviso(4)])
  assert.equal(unico().ms, 5000)
  disparar()
  assert.deepEqual(ids(), [4])
  // A siete días vista se acota a uno: despierta, no borra y vuelve a armarse.
  for (let dia = 0; dia < 6; dia++) disparar()
  assert.deepEqual(ids(), [4])
  disparar()
  assert.deepEqual([ids(), relojes.size], [[], 0])
})

test("en ahorro se para y al volver barre lo vencido", () => {
  setNotifications([aviso(5, { lifetime: "timed", expiresAt: ahora + 5000 })])
  setSuspendido(true)
  assert.equal(relojes.size, 0)
  setNotifications([...notifications.get(), aviso(6)])
  assert.equal(relojes.size, 0)
  ahora += 60_000
  setSuspendido(false)
  assert.deepEqual(ids(), [6])
  unico()
})

test("una caducidad más cercana que la armada adelanta el temporizador", () => {
  setNotifications([aviso(7, { lifetime: "timed", expiresAt: ahora + 90_000 })])
  assert.equal(unico().ms, 90_000)
  setNotifications([...notifications.get(), aviso(8, { lifetime: "timed", expiresAt: ahora + 1000 })])
  assert.equal(unico().ms, 1000)
  disparar()
  assert.deepEqual(ids(), [7])
  assert.equal(unico().ms, 89_000)
})
