import { test } from "node:test"
import assert from "node:assert/strict"
import { normalizarModos } from "../../../../ags/servicios/pantalla/modos.ts"

test("los modos sin id único o sin nombre se descartan y los valores se sanean", () => {
  assert.deepEqual(normalizarModos([
    null, 7, {}, { id: "", nombre: "a" }, { id: "s", nombre: "  " },
    { id: "a", nombre: "  Cine ", temp: 200, brightness: "150" },
    { id: "a", nombre: "Repetido" },
    { id: "b", nombre: "Lectura", temp: 0 },
  ]), [
    { id: "a", nombre: "Cine", temp: 1000, brightness: 100 },
    { id: "b", nombre: "Lectura", temp: 0, brightness: null },
  ])
  for (const basura of [null, {}, "x"]) assert.deepEqual(normalizarModos(basura), [])
})
