import { test } from "node:test"
import assert from "node:assert/strict"
import { formatearBytes, severidadUso } from "../../../../ags/servicios/disco/formato.ts"

test("tamaños y severidad: unidades binarias, coma decimal y «—» si no hay dato", () => {
  assert.deepEqual([null, NaN, -1].map((v) => formatearBytes(v)), ["—", "—", "—"])
  assert.deepEqual([0, 512, 2048, 5 * 1024 ** 3, 1.5 * 1024 ** 3].map((v) => formatearBytes(v)),
    ["0 B", "512 B", "2 KiB", "5 GiB", "1,5 GiB"])
  assert.deepEqual([74, 75, 90].map((p) => severidadUso(p)), [severidadUso(0), "aviso", "critico"])
})
