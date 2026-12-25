import { test } from "node:test"
import assert from "node:assert/strict"
import { componerFilas, geometriaControl, mismasFilas, resumenTileCamara } from "../../../../ags/modulos/ajustes-rapidos/camaraQsDatos.ts"

const cam = (clave: string) => ({ clave, nombre: `Camara ${clave}`, nodo: "/dev/video0", usb: true })
const libre = { enUso: false, desde: null, camaras: [] }

test("el tile: en uso manda sobre bloqueada; una preferida desenchufada cae a la primera", () => {
  const enUso = resumenTileCamara([cam("a")], null, { ...libre, enUso: true }, true)
  assert.deepEqual([enUso.subtitulo, enUso.activo, enUso.enUso], ["En uso", true, true])
  const bloqueada = resumenTileCamara([cam("a"), cam("b")], "desenchufada", libre, true)
  assert.deepEqual([bloqueada.subtitulo, bloqueada.activo], ["Camara a", false])
  assert.equal(resumenTileCamara([cam("a"), cam("b")], "b", libre, false).subtitulo, "Camara b")
  assert.equal(resumenTileCamara([], null, libre, false).subtitulo, "Sin cámara")
})

test("el mismo control de otra cámara es otra fila", () => {
  const controles = [{ nombre: "brightness" }] as never
  assert.equal(mismasFilas(componerFilas("a", controles), componerFilas("a", controles)), true)
  assert.equal(mismasFilas(componerFilas("a", controles), componerFilas("b", controles)), false)
})

test("el deslizador va en pasos: ida y vuelta dentro del rango, también si es degenerado", () => {
  const g = geometriaControl({ min: -64, max: 64, paso: 16 } as never)
  assert.equal(g.pasos, 8)
  assert.deepEqual([g.aValor(g.aPosicion(16)), g.aValor(99), g.aValor(-3), g.aPosicion(999)], [16, 64, -64, 8])
  const plano = geometriaControl({ min: 5, max: 5, paso: 0 } as never)
  assert.deepEqual([plano.pasos, plano.aValor(1)], [1, 5])
})
