import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ACTUALIZACIONES_VACIAS, interpretarActualizaciones } from "../../../../ags/servicios/sistema/actualizacionesDatos.ts"

test("un JSON a medias, nulo o con tipos raros degrada sin romper", () => {
  for (const malo of ["", "{\"system\":", "null"]) assert.equal(interpretarActualizaciones(malo), ACTUALIZACIONES_VACIAS)
  const d = interpretarActualizaciones(JSON.stringify({
    system: -1, kernel: [{ name: "linux-falso", from: "1", to: 2 }, null, { to: "3" }], gpu: "no", systemSample: ["a", 1],
  }))
  assert.deepEqual(d, {
    system: 0, kernel: [{ name: "linux-falso", from: "1", to: "" }], gpu: [], watched: [], updateCmd: "", systemSample: ["a"],
  })
})

test("contrato: updates-monitor.sh escribe todas las claves que se leen", () => {
  const script = readFileSync(new URL("../../../../hypr/scripts/updates-monitor.sh", import.meta.url), "utf8")
  for (const clave of Object.keys(ACTUALIZACIONES_VACIAS)) assert.match(script, new RegExp(`\\b${clave}\\b`), clave)
})
