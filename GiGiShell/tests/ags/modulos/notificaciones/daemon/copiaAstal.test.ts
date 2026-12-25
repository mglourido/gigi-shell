// Las copias de AstalNotifd: sin cerrarlas, dconf crece sin tope.
import test from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, relojes, simular, vencer } from "../../../servicios/energia/_falsos.ts"

const cerradas: number[] = []
const copias = [1, 2, 3].map((id) => ({ id, dismiss: () => { cerradas.push(id) } }))
const [notifications] = createState([{ id: 2 }])

simular({
  "gi://AstalNotifd": { default: { get_default: () => ({
    get_notifications: () => copias, get_notification: (id: number) => copias.find((c) => c.id === id) ?? null,
  }) } },
  "gi://GLib": { default: { ...GLib, idle_add: (p: number, fn: () => unknown) => GLib.timeout_add(p, 0, fn) } },
  "../store.ts": { notifications },
})
console.log = () => {}

const copiaAstal = await import("../../../../../ags/modulos/notificaciones/daemon/copiaAstal.ts")

test("la purga cierra solo lo que el almacén ya no tiene", () => {
  copiaAstal.purgarCopiasHuerfanas()
  assert.deepEqual(cerradas.splice(0), [1, 3])
})

test("el cierre suelto espera al bucle principal y tolera que no haya copia", () => {
  copiaAstal.cerrarCopiaAstalAlTerminar(1)
  copiaAstal.cerrarCopiaAstalAlTerminar(3_000_000_000)
  assert.deepEqual(cerradas, [])
  vencer()
  assert.deepEqual(cerradas, [1])
  assert.equal(relojes.size, 0)
})
