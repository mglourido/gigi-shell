import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

let falla = true
let temporizadorActivo = false
simular({
  "gi://GLib": { default: {
    PRIORITY_DEFAULT: 0,
    SOURCE_CONTINUE: true,
    timeout_add: () => {
      if (falla) throw new Error("temporizador no disponible")
      temporizadorActivo = true
      return 1
    },
    source_remove: () => { temporizadorActivo = false },
  } },
})
const { crearPollerMonitores } = await import("../../../../ags/servicios/pantalla/pollerMonitores.ts")

test("si no se pudo abrir, el siguiente intento se limpia al cerrar", () => {
  const poller = crearPollerMonitores(async () => [], () => {})
  assert.throws(() => poller.acquire())
  falla = false
  poller.acquire()
  assert.equal(temporizadorActivo, true)
  poller.release()
  assert.equal(temporizadorActivo, false)
})
