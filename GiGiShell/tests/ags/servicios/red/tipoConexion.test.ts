import { test } from "node:test"
import assert from "node:assert/strict"
import { determinarTipoRed } from "../../../../ags/servicios/red/tipoConexion.ts"

test("la red primaria manda si está activa; si no, lo que haya", () => {
  assert.equal(determinarTipoRed("wifi", true, true), "wifi")
  assert.equal(determinarTipoRed("wired", false, true), "wifi")
  assert.equal(determinarTipoRed("unknown", true, true), "wired")
  assert.equal(determinarTipoRed("wifi", false, false), "none")
})
