import { test } from "node:test"
import assert from "node:assert/strict"
import { barrasActivas } from "../../../../../../ags/modulos/barra/indicadores/conectividad/datosRed.ts"
import { determinarTipoRed } from "../../../../../../ags/servicios/red/tipoConexion.ts"

test("la red primaria manda si está activa; si no, lo que haya", () => {
  assert.equal(determinarTipoRed("wifi", true, true), "wifi")
  assert.equal(determinarTipoRed("wired", false, true), "wifi")
  assert.equal(determinarTipoRed("unknown", true, true), "wired")
  assert.equal(determinarTipoRed("wifi", false, false), "none")
})

test("las barras cambian justo en sus umbrales", () => {
  assert.deepEqual([0, 14, 15, 35, 60, 79, 80, 100].map(barrasActivas), [0, 0, 1, 2, 3, 3, 4, 4])
})
