import test from "node:test"
import assert from "node:assert/strict"
import { bandaWifi, canalWifi, puntosAccesoVisibles, velocidadMaxima } from "../../../../ags/modulos/ajustes-rapidos/listaWifi.ts"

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

test("una red conectada va primero y conserva su punto activo aunque otro tenga más señal", () => {
  const flojo = { ssid: "Casa", strength: 18 }
  const activo = { ssid: "Casa", strength: 34 }
  const cafe = { ssid: "Cafe", strength: 91 }
  const garaje = { ssid: "Garaje", strength: 42 }
  const visibles = puntosAccesoVisibles([flojo, cafe, garaje, activo], "Casa", activo, "")

  assert.deepEqual(visibles, [activo, cafe, garaje])
})

test("el buscador recorta espacios, ignora mayúsculas y deja una fila por SSID", () => {
  const flojo = { ssid: "Cafe", strength: 22 }
  const fuerte = { ssid: "Cafe", strength: 83 }
  const libre = { ssid: "Libre", strength: 45 }
  const oculto = { ssid: null, strength: 100 }

  assert.deepEqual(puntosAccesoVisibles([flojo, libre, oculto, fuerte], "", null, "  cAfE  "), [fuerte])
  assert.deepEqual(puntosAccesoVisibles([flojo, libre, oculto, fuerte], "", null, "  "), [fuerte, libre])
})
