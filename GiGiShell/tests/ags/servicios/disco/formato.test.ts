import { test } from "node:test"
import assert from "node:assert/strict"
import { formatearBytes, formatearFecha, fraccionUso, severidadUso } from "../../../../ags/servicios/disco/formato.ts"

test("tamaños y severidad: unidades binarias, coma decimal y «—» si no hay dato", () => {
  assert.deepEqual([null, NaN, -1].map((v) => formatearBytes(v)), ["—", "—", "—"])
  assert.deepEqual([0, 512, 2048, 5 * 1024 ** 3, 1.5 * 1024 ** 3].map((v) => formatearBytes(v)),
    ["0 B", "512 B", "2 KiB", "5 GiB", "1,5 GiB"])
  assert.deepEqual([74, 75, 90].map((p) => severidadUso(p)), [severidadUso(0), "aviso", "critico"])
})

test("la barra de uso se queda entre 0 y 1, y sin sondeo no hay fecha", () => {
  assert.deepEqual([fraccionUso(25, 100), fraccionUso(300, 100), fraccionUso(-1, 100), fraccionUso(1, 0), fraccionUso(NaN, 9)],
    [0.25, 1, 0, 0, 0])
  assert.deepEqual([formatearFecha(0), formatearFecha(null), formatearFecha(NaN)], ["", "", ""])
  const epoch = new Date(2026, 0, 5, 7, 4).getTime() / 1000
  assert.equal(formatearFecha(epoch), "05/01/2026 07:04")
})
