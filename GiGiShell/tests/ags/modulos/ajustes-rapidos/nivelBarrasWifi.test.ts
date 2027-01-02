import assert from "node:assert/strict"
import test from "node:test"
import { barrasActivas } from "../../../../ags/modulos/ajustes-rapidos/componentes/nivelBarrasWifi.ts"

test("las barras cambian solo al cruzar 15, 35, 60 y 80 por ciento", () => {
  for (const [intensidad, barras] of [
    [0, 0], [14, 0], [15, 1], [34, 1], [35, 2], [59, 2], [60, 3], [79, 3], [80, 4], [100, 4],
  ]) assert.equal(barrasActivas(intensidad), barras, `${intensidad}%`)
})
