import { test } from "node:test"
import assert from "node:assert/strict"
import { getBluetoothTileInfo } from "../../../../ags/servicios/bluetooth/tileState.ts"

test("el tile nunca se pinta encendido sin adaptador o apagado", () => {
  for (const [soportado, encendido] of [[false, true], [true, false]]) {
    const t = getBluetoothTileInfo(soportado, encendido, [{ connected: true, name: "Auriculares" }])
    assert.equal(t.active, false)
  }
  assert.equal(getBluetoothTileInfo(true, true, []).active, true)
  assert.equal(getBluetoothTileInfo(true, true, [{ connected: true, alias: "Cascos", name: "X" }]).label, "Cascos")
})
