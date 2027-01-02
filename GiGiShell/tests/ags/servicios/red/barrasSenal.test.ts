import { test } from "node:test"
import assert from "node:assert/strict"
import { barrasActivas } from "../../../../ags/servicios/red/barrasSenal.ts"

test("las barras cambian justo en sus umbrales", () => {
  assert.deepEqual([0, 14, 15, 34, 35, 59, 60, 79, 80, 100].map(barrasActivas), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4])
})
