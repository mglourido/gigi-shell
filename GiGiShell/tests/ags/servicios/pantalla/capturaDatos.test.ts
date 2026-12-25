// Contrato con hypr/scripts/screencast-monitor.sh, que escribe screencast.json.
import { test } from "node:test"
import assert from "node:assert/strict"
import { CAPTURA_VACIA, interpretarCaptura, tooltipCaptura } from "../../../../ags/servicios/pantalla/capturaDatos.ts"

const json = (v: unknown) => interpretarCaptura(JSON.stringify(v))

test("interpreta lo que escribe el monitor y agrupa por tipo sin repetir apps", () => {
  const datos = json({ active: true, checkedAt: 1, sources: [
    { kind: "record", app: "wf-recorder" }, { kind: "share", app: "Charla" }, { kind: "share", app: "Charla" },
  ] })
  assert.equal(datos.active, true)
  assert.equal(tooltipCaptura(datos), "Compartiendo pantalla · Charla\nGrabando pantalla · wf-recorder")
})

test("un fichero roto o sin fuentes válidas no enciende el indicador", () => {
  for (const roto of ["", "{", "null", "[]", "7"]) assert.equal(interpretarCaptura(roto).active, false, roto)
  assert.equal(interpretarCaptura("{"), CAPTURA_VACIA)
  assert.deepEqual(json({ active: true, sources: [null, { kind: "otro", app: "x" }, { kind: "share" }] }),
    { active: false, sources: [] })
  assert.equal(json({ active: "true", sources: [{ kind: "share", app: "x" }] }).active, false)
})
