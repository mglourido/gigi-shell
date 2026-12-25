import { test } from "node:test"
import assert from "node:assert/strict"
import { bitsPorCanal, diagonalPulgadas, identidadMonitor, parsearMonitores } from "../../../../../ags/modulos/ajustes/sistema/monitores.ts"

const bruto = {
  name: "DP-1", make: "Marca Ejemplo", model: "PANEL 27", width: 2560, height: 1440,
  physicalWidth: 600, physicalHeight: 340, refreshRate: 143.99, scale: 1.25, currentFormat: "XRGB2101010",
}

test("lee la forma de `hyprctl monitors -j` y tolera claves ausentes", () => {
  const [completo, minimo, ...resto] = parsearMonitores(JSON.stringify([bruto, { name: "HDMI-A-1", width: -1 }, {}, null, 4]))
  assert.equal(resto.length, 0)
  assert.equal(completo.anchoFisico, 600)
  assert.equal(identidadMonitor(completo), "Marca Ejemplo PANEL 27")
  assert.ok(Math.abs(diagonalPulgadas(completo)! - 27.15) < 0.01)
  assert.equal(minimo.ancho, 0)
  assert.equal(identidadMonitor(minimo), "HDMI-A-1")
  assert.equal(diagonalPulgadas(minimo), null)
})

test("una salida que no es la lista esperada da lista vacía", () => {
  for (const roto of ["", "{", "{}", "null", "unknown request"]) assert.deepEqual(parsearMonitores(roto), [], roto)
})

test("no repite el fabricante y solo da bits de formatos conocidos", () => {
  const [m] = parsearMonitores(JSON.stringify([{ ...bruto, make: "ACME", model: "Acme-X1" }]))
  assert.equal(identidadMonitor(m), "Acme-X1")
  assert.deepEqual(["XRGB8888", "XBGR2101010", "xrgb16161616f", "NV12", ""].map(bitsPorCanal), [8, 10, 16, null, null])
})
