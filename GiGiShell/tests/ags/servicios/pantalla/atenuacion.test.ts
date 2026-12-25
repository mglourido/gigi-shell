import { test } from "node:test"
import assert from "node:assert/strict"
import { componerBrillo, DIM_FLOOR, GAMMA_MIN, repartirBrillo } from "../../../../ags/servicios/pantalla/atenuacion.ts"

const casi = (real: number, esperado: number) => assert.ok(Math.abs(real - esperado) < 1e-9, `${real} ≠ ${esperado}`)

test("los dos tramos son continuos en el suelo y nunca dejan la pantalla en negro", () => {
  casi(repartirBrillo(1).hardware, 1)
  casi(repartirBrillo(DIM_FLOOR).hardware, 0)
  casi(repartirBrillo(DIM_FLOOR).gamma, 1)
  casi(repartirBrillo(DIM_FLOOR - 1e-12).gamma, 1)
  casi(repartirBrillo(0).gamma, GAMMA_MIN)
  assert.ok(GAMMA_MIN > 0)
})

test("componerBrillo deshace el reparto en la zona de hardware", () => {
  for (const v of [DIM_FLOOR, 0.5, 0.8, 1]) casi(componerBrillo(repartirBrillo(v).hardware), v)
})

test("una lectura rota no produce NaN", () => {
  for (const v of [NaN, Infinity, -2]) {
    assert.ok(Number.isFinite(repartirBrillo(v).gamma))
    assert.ok(Number.isFinite(componerBrillo(v)))
  }
})
