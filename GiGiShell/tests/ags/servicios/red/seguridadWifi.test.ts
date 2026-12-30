import assert from "node:assert/strict"
import test from "node:test"
import { autenticacionWifi, tipoSeguridad } from "../../../../ags/servicios/red/seguridadWifi.ts"

test("tipoSeguridad", () => {
  assert.equal(tipoSeguridad(0, 0, 0), "Abierta")
  assert.equal(tipoSeguridad(1, 0, 0), "WEP")
  assert.equal(tipoSeguridad(1, 0, 0x108), "WPA2")
  assert.equal(tipoSeguridad(1, 0x104, 0), "WPA")
  assert.equal(tipoSeguridad(1, 0x104, 0x108), "WPA/WPA2")
  assert.equal(tipoSeguridad(1, 0, 0x400), "WPA3")
  assert.equal(tipoSeguridad(1, 0, 0x500), "WPA2/WPA3")
  assert.equal(tipoSeguridad(1, 0, 0x200), "WPA2 Empresarial")
  assert.equal(tipoSeguridad(0, 0, 0x800), "Abierta (OWE)")
})

test("la conexión distingue perfiles empresariales, claves personales y OWE", () => {
  assert.deepEqual(autenticacionWifi(1, 0, 0x2000), { admiteEap: true, admiteCredencial: false })
  assert.deepEqual(autenticacionWifi(1, 0, 0x600), { admiteEap: true, admiteCredencial: true })
  assert.deepEqual(autenticacionWifi(1, 0, 0x800), { admiteEap: false, admiteCredencial: false })
  assert.deepEqual(autenticacionWifi(1, 0, 0), { admiteEap: false, admiteCredencial: true })
})
