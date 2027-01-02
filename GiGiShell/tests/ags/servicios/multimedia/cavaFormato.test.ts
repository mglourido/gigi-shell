import { test } from "node:test"
import assert from "node:assert/strict"
import { BANDAS, configuracionCava, parsearFrameCava } from "../../../../ags/servicios/multimedia/cavaFormato.ts"
import { ESCALA_ESPECTRO } from "../../../../ags/servicios/multimedia/normalizarEspectro.ts"

test("la configuración de cava conserva el protocolo de 13 bandas mono", () => {
  const lineas = configuracionCava(42).trimEnd().split("\n")
  for (const linea of ["framerate = 30", `bars = ${BANDAS}`, "source = 42.monitor", "data_format = ascii",
    `ascii_max_range = ${ESCALA_ESPECTRO}`, "channels = mono", "raw_target = /dev/stdout"]) {
    assert.ok(lineas.includes(linea), linea)
  }
})

test("parsea exactamente las bandas, limita niveles y descarta frames rotos", () => {
  const parsear = (valores: number[]) => parsearFrameCava(`${valores.join(";")};`)
  assert.deepEqual(parsear([0, ESCALA_ESPECTRO / 2, ESCALA_ESPECTRO, ESCALA_ESPECTRO * 2, ...Array(9).fill(0)]),
    [0, 0.5, 1, 1, ...Array(9).fill(0)])
  assert.equal(parsearFrameCava("1;2;3"), null)
  assert.equal(parsearFrameCava(`${Array(BANDAS).fill("x").join(";")};`), null)
})
