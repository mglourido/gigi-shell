// ¿Es nuestro el nombre de las notificaciones? Si no, no llega ninguna y hay que avisar.
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createState, ejecutados, execAsync, simular } from "../../../servicios/energia/_falsos.ts"

let dueno: string | null = null
let comm = ""
let cambiarDueno = () => {}
const bus = {
  get_unique_name: () => ":1.ags",
  signal_subscribe: (...args: any[]) => { cambiarDueno = args.at(-1) },
  call_sync: (_a: string, _b: string, _c: string, metodo: string) => {
    if (metodo === "GetNameOwner") {
      if (dueno === null) throw new Error("NameHasNoOwner")
      return { deep_unpack: () => [dueno] }
    }
    return { deep_unpack: () => [4242] }
  },
}

simular({
  "ags": { createState },
  "ags/process": { execAsync },
  "gi://Gio": { default: { bus_get_sync: () => bus, BusType: {}, DBusCallFlags: {}, DBusSignalFlags: {} } },
  "gi://GLib": { default: {
    Variant: class {}, file_get_contents: () => [true, new TextEncoder().encode(`${comm}\n`)],
  } },
})
console.error = () => {}

const m = await import("../../../../../ags/modulos/notificaciones/daemon/comprobacion.ts")
let vaciados = 0
m.alSerNuestroElNombre(() => { throw new Error("uno que falla") })
m.alSerNuestroElNombre(() => { vaciados++ })
const pasar = (nuevo: string | null, proceso = "") => { dueno = nuevo; comm = proceso; cambiarDueno() }

test("nombre libre no es conflicto ni es nuestro", () => {
  m.initNotifDaemonCheck()
  assert.deepEqual([m.notifDaemonConflict.get(), vaciados], [null, 0])
})

test("otro daemon se denuncia una vez y se apaga al soltar el nombre", () => {
  pasar(":1.otro", "dunst"); pasar(":1.otro", "dunst")
  assert.deepEqual(m.notifDaemonConflict.get(), { pid: 4242, comm: "dunst" })
  assert.equal(ejecutados.filter((a) => a[0] === "notify-send").length, 1)
  pasar(":1.ags")
  assert.deepEqual([m.notifDaemonConflict.get(), vaciados], [null, 1])
})

test("el respaldo propio no es un intruso: se reconoce por el nombre de su binario", () => {
  const cargo = readFileSync(new URL("../../../../../notif-respaldo/Cargo.toml", import.meta.url), "utf8")
  const binario = /^name = "([^"]+)"/m.exec(cargo)![1]
  pasar(":1.respaldo", binario.slice(0, 15)) // el kernel corta `comm` a 15
  assert.equal(m.notifDaemonConflict.get(), null)
})
