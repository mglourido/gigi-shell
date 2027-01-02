import { test } from "node:test"
import assert from "node:assert/strict"
import { BANDAS, parsearFrameCava } from "../../../../ags/servicios/multimedia/cavaFormato.ts"
import { ESCALA_ESPECTRO } from "../../../../ags/servicios/multimedia/normalizarEspectro.ts"

test("parsea exactamente las bandas, limita niveles y descarta frames rotos", () => {
  const parsear = (valores: number[]) => parsearFrameCava(`${valores.join(";")};`)
  assert.deepEqual(parsear([0, ESCALA_ESPECTRO / 2, ESCALA_ESPECTRO, ESCALA_ESPECTRO * 2, ...Array(9).fill(0)]),
    [0, 0.5, 1, 1, ...Array(9).fill(0)])
  assert.equal(parsearFrameCava("1;2;3"), null)
  assert.equal(parsearFrameCava(`${Array(BANDAS).fill("x").join(";")};`), null)
})
