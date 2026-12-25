// Normalización de las 13 bandas de `cava`: la onda no puede salirse ni quedarse con NaN.
import { test } from "node:test"
import assert from "node:assert/strict"
import { NormalizadorEspectro } from "../../../../ags/servicios/multimedia/normalizarEspectro.ts"

test("el pico llena la barra y la forma se conserva sin depender del volumen", () => {
  const alto = new NormalizadorEspectro().normalizar([0.4, 0.2], 1, 1)
  const bajo = new NormalizadorEspectro().normalizar([0.004, 0.002], 0.01, 1)
  assert.deepEqual(alto, [0.9, 0.45])
  assert.deepEqual(bajo.map((v) => +v.toFixed(6)), [0.9, 0.45])
})

test("silencio, ganancia nula o basura dan ceros", () => {
  const n = new NormalizadorEspectro()
  assert.deepEqual(n.normalizar([0, 0], 1, 1), [0, 0])
  assert.deepEqual(n.normalizar([0.5, 0.5], 0, 2), [0, 0])
  assert.deepEqual(n.normalizar([NaN, -1], 1, 3), [0, 0])
})

test("tras un golpe la referencia cae despacio, y `reiniciar` la olvida", () => {
  const n = new NormalizadorEspectro()
  n.normalizar([1], 1, 10)
  const [enseguida] = n.normalizar([0.1], 1, 10.03)
  assert.ok(enseguida < 0.12, `${enseguida}`)
  const [despues] = n.normalizar([0.1], 1, 30)
  assert.ok(despues > 0.8, `${despues}`)
  n.normalizar([1], 1, 31)
  n.reiniciar()
  assert.equal(n.normalizar([0.1], 1, 31.1)[0], 0.9)
})
