import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular, turno } from "../energia/_falsos.ts"

const llamadas: string[] = []
let responder: ((error?: Error) => void)[] = []
const bus = { call: (...a: any[]) => {
  llamadas.push(`${a[1]} ${a[3]}`)
  let error: Error | undefined
  responder.push((e) => { error = e; a.at(-1)({ call_finish: () => { if (error) throw error } }, null) })
} }
const adaptador = { discovering: false, connect: () => 1, disconnect: () => {}, get_property: (_n: string, v: any) => { v.valor = "/org/bluez/hci9" } }
const bt = { adapter: adaptador, isPowered: true }
class Value { valor = ""; init() {} get_string() { return this.valor } }
simular({
  "gi://AstalBluetooth": { default: { get_default: () => bt } },
  "gi://Gio": { default: { BusType: { SYSTEM: 0 }, DBusCallFlags: { NONE: 0 }, bus_get_sync: () => bus } },
  "gi://GObject": { default: { Value, TYPE_STRING: 0 } },
  "ags": { createState },
})
const d = await import("../../../../ags/servicios/bluetooth/descubrimiento.ts")
const contestar = async (error?: Error) => { responder.shift()!(error); await turno() }
const [menuA, menuB] = [{}, {}]

test("dos menús comparten un escaneo y solo el último en irse lo para", async () => {
  d.pedirDescubrimiento(menuA)
  d.pedirDescubrimiento(menuB)
  await contestar()
  d.soltarDescubrimiento(menuA)
  assert.deepEqual(llamadas, ["/org/bluez/hci9 StartDiscovery"])
  d.soltarDescubrimiento(menuB)
  await contestar()
  assert.equal(llamadas.at(-1), "/org/bluez/hci9 StopDiscovery")
  assert.equal(d.escaneandoBt.get(), false)
})

test("cerrar el menú con el arranque en vuelo no deja un escaneo huérfano", async () => {
  llamadas.length = 0
  d.pedirDescubrimiento(menuA)
  d.soltarDescubrimiento(menuA)
  await contestar()
  await contestar()
  assert.deepEqual(llamadas.map((l) => l.split(" ")[1]), ["StartDiscovery", "StopDiscovery"])
})

test("un fallo pausa los reintentos hasta que el usuario rearma", async () => {
  llamadas.length = 0
  d.pedirDescubrimiento(menuA)
  await contestar(new Error("org.bluez.Error.Failed"))
  assert.equal(d.escaneandoBt.get(), false)
  d.pedirDescubrimiento(menuA)
  assert.equal(llamadas.length, 1)
  d.rearmarDescubrimiento()
  d.pedirDescubrimiento(menuA)
  assert.equal(llamadas.length, 2)
  await contestar()
  d.soltarDescubrimiento(menuA)
})
