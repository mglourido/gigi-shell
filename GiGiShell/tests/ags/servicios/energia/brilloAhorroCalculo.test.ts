import { test } from "node:test"
import assert from "node:assert/strict"
import { objetivoBrilloAhorro, MINIMO_BRILLO_AHORRO } from "../../../../ags/servicios/energia/brilloAhorroCalculo.ts"

const casi = (real: number | null, esperado: number) =>
  assert.ok(real !== null && Math.abs(real - esperado) < 1e-9, `${real} ≠ ${esperado}`)

test("modo fijo apunta al valor pedido; relativo resta puntos, no un porcentaje", () => {
  casi(objetivoBrilloAhorro(0.8, "fijo", 40, 20), 0.4)
  casi(objetivoBrilloAhorro(0.3, "relativo", 40, 10), 0.2)
})

test("el modo fijo nunca sube: por debajo del objetivo cae al relativo", () => {
  casi(objetivoBrilloAhorro(0.3, "fijo", 40, 10), 0.2)
  casi(objetivoBrilloAhorro(0.4, "fijo", 40, 10), 0.3)
})

test("nunca baja del suelo visible", () => {
  casi(objetivoBrilloAhorro(0.1, "relativo", 40, 50), MINIMO_BRILLO_AHORRO)
  casi(objetivoBrilloAhorro(0.8, "fijo", 0, 20), MINIMO_BRILLO_AHORRO)
})

test("en el suelo o sin margen devuelve null (no escribir), nunca sube al mínimo", () => {
  for (const base of [0, 0.02, MINIMO_BRILLO_AHORRO]) {
    assert.equal(objetivoBrilloAhorro(base, "relativo", 40, 20), null)
    assert.equal(objetivoBrilloAhorro(base, "fijo", 40, 20), null)
  }
  assert.equal(objetivoBrilloAhorro(0.5, "relativo", 40, 0), null)
})

test("lecturas rotas del hardware: fuera de rango se acota y NaN no escribe", () => {
  casi(objetivoBrilloAhorro(7, "relativo", 40, 20), 0.8)
  assert.equal(objetivoBrilloAhorro(-1, "fijo", 40, 20), null)
  assert.equal(objetivoBrilloAhorro(NaN, "fijo", 40, 20), null)
})
