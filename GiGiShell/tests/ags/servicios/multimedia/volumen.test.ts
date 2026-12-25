// La escala 0-200 % de los deslizadores y la del micrófono: un error aquí es un salto de volumen.
import { test } from "node:test"
import assert from "node:assert/strict"
import { ajustarVolumen, estaAmplificado, VOLUMEN_MAX } from "../../../../ags/servicios/multimedia/volumenAmplificado.ts"
import {
  crudoDesdePorcentajeMic, fraccionMostradaMic, porcentajeMic,
} from "../../../../ags/servicios/multimedia/volumenMicrofono.ts"

test("redondea al 1 % e imanta solo alrededor del 100 %", () => {
  assert.equal(ajustarVolumen(0.97), 1)
  assert.equal(ajustarVolumen(1.03), 1)
  assert.equal(ajustarVolumen(0.96), 0.96)
  assert.equal(ajustarVolumen(1.04), 1.04)
  assert.equal(ajustarVolumen(0.473).toFixed(4), "0.4700")
  assert.equal(ajustarVolumen(0.5), 0.5)
})

test("nunca sale del rango, ni con basura", () => {
  assert.equal(ajustarVolumen(5), VOLUMEN_MAX)
  assert.equal(ajustarVolumen(-1), 0)
  assert.equal(ajustarVolumen(NaN), 0)
  assert.equal(ajustarVolumen(Infinity), 0)
  assert.equal(ajustarVolumen(1.9, 1.5), 1.5)
  assert.equal(ajustarVolumen(0.49, 0.5), 0.49)
  assert.equal(ajustarVolumen(0.99, 0.5), 0.5, "sin imán si el tope no llega al 100 %")
})

test("amplificado es estrictamente por encima del 100 %", () => {
  assert.equal(estaAmplificado(1), false)
  assert.equal(estaAmplificado(1.01), true)
  assert.equal(estaAmplificado(NaN), false)
})

test("micrófono: el 100 % de la interfaz es el 100 % de PipeWire y se recorta al 200 %", () => {
  assert.equal(porcentajeMic(1), 100)
  assert.equal(porcentajeMic(0.4), 40)
  assert.equal(porcentajeMic(4), 200)
  assert.equal(porcentajeMic(-0.1), 0)
  assert.equal(porcentajeMic(NaN), 0)
  assert.equal(fraccionMostradaMic(Infinity), 0)
  assert.equal(crudoDesdePorcentajeMic(150), 1.5)
  assert.equal(crudoDesdePorcentajeMic(999), 2)
  assert.equal(crudoDesdePorcentajeMic(-5), 0)
  assert.equal(crudoDesdePorcentajeMic(NaN), 0)
})
