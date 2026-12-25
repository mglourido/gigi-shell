import test from "node:test"
import assert from "node:assert/strict"
import { bandaWifi, canalWifi, tipoSeguridad, velocidadMaxima } from "../../../../ags/modulos/ajustes-rapidos/listaWifi.ts"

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

test("banda, canal y velocidad", () => {
  assert.equal(bandaWifi(2437), "2,4 GHz")
  assert.equal(bandaWifi(5180), "5 GHz")
  assert.equal(bandaWifi(5955), "6 GHz")
  assert.equal(bandaWifi(0), "—")
  assert.equal(canalWifi(2412), 1)
  assert.equal(canalWifi(2484), 14)
  assert.equal(canalWifi(5180), 36)
  assert.equal(canalWifi(5955), 1)
  assert.equal(canalWifi(0), null)
  assert.equal(velocidadMaxima(866000), "866 Mbps")
  assert.equal(velocidadMaxima(0), "—")
})
