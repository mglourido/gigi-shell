import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, simular } from "../energia/_falsos.ts"

let callbackTick: (() => boolean) | undefined
let siguienteId = 0
const quitados: number[] = []
simular({
  "gi://GLib": { default: {
    ...GLib,
    timeout_add: (_prioridad: number, _intervalo: number, callback: () => boolean) => {
      callbackTick = callback
      return ++siguienteId
    },
    source_remove: (id: number) => { quitados.push(id) },
  } },
})

const { crearPollerMonitores, firmaMonitores } = await import("../../../../ags/servicios/pantalla/pollerMonitores.ts")

const monitor = (scale = 1) => ({
  name: "DP-1", description: "Panel", width: 1920, height: 1080, refreshRate: 144,
  scale, x: 0, y: 0, vrr: false, focused: true, disabled: false, mirrorOf: "none",
  transform: 0, availableModes: ["1920x1080@144"],
})

test("solo publica firmas nuevas y conserva cambios relevantes del monitor", async () => {
  let actual = [monitor()]
  const recibidos: unknown[] = []
  const poller = crearPollerMonitores(async () => actual, (lista) => recibidos.push(lista))
  await poller.refresh()
  await poller.refresh()
  actual = [monitor(1.25)]
  await poller.refresh()
  assert.equal(recibidos.length, 2)
  assert.notEqual(firmaMonitores([monitor()]), firmaMonitores([monitor(1.25)]))
})

test("mantiene un timer mientras haya consumidores y solo arranca uno", async () => {
  const poller = crearPollerMonitores(async () => [monitor()], () => {})
  poller.acquire()
  poller.acquire()
  await Promise.resolve()
  assert.equal(siguienteId, 1)
  assert.equal(callbackTick?.(), true)
  poller.release()
  assert.equal(quitados.length, 0)
  poller.release()
  assert.deepEqual(quitados, [1])
})
