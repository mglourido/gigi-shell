import { test } from "node:test"
import assert from "node:assert/strict"
import { apagadoConfirmado, esRespuestaEnCurso } from "../../../../ags/servicios/bluetooth/estadoAdaptador.ts"

test("un apagado real deja PowerState en off u off-blocked", () => {
  assert.equal(apagadoConfirmado("off"), true)
  assert.equal(apagadoConfirmado("off-blocked"), true)
})

test("Powered=false con PowerState aún en on es el adaptador dándose de baja, no un apagado", () => {
  assert.equal(apagadoConfirmado("on"), false)
  assert.equal(apagadoConfirmado("on-disabling"), false)
  assert.equal(apagadoConfirmado("off-enabling"), false)
})

test("lectura fallida (objeto ya borrado) no confirma; BlueZ sin PowerState conserva lo de antes", () => {
  assert.equal(apagadoConfirmado(undefined), false)
  assert.equal(apagadoConfirmado(null), true)
})

test("reconoce InProgress en el texto de un GLib.Error o de un Error", () => {
  const glibError = { message: "GDBus.Error:org.bluez.Error.InProgress: Operation already in progress" }
  assert.equal(esRespuestaEnCurso(glibError), true)
  assert.equal(esRespuestaEnCurso(new Error("GDBus.Error:org.bluez.Error.NotReady: Resource Not Ready")), false)
  assert.equal(esRespuestaEnCurso("org.bluez.Error.InProgress"), true)
  assert.equal(esRespuestaEnCurso(null), false)
})
