import { test } from "node:test"
import assert from "node:assert/strict"
import { intervaloPorPixel } from "../../../ags/utilidades/fpsRecorrido.ts"

test("recorrido: nunca por encima de los Hz ni por debajo de un paso por segundo", () => {
  assert.deepEqual([[0, 144], [30, 144], [9999, 144], [9999, 0.5]].map(([v, hz]) => intervaloPorPixel(v, hz)), [1000, 33, 7, 2000])
})
