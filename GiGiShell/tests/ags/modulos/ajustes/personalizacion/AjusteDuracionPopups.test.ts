// Los campos de duración de los popups: se escriben en segundos (con coma o punto) y se guardan en ms.
import assert from "node:assert/strict"
import test from "node:test"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"

const m = sinAgs ? null : await cargarTsx("ags/modulos/ajustes/personalizacion/AjusteDuracionPopups.tsx", {
  exportar: ["aSegundos", "aMilisegundos"],
  dobles: { "ags/modulos/ajustes/preferences": {} },
})

test("enseña segundos con coma, sin decimales cuando son redondos", { skip: sinAgs }, () => {
  assert.deepEqual([10000, 5500, 1234].map(m.aSegundos), ["10", "5,5", "1,2"])
})

test("lee coma o punto, y rechaza lo que no sea un tiempo positivo", { skip: sinAgs }, () => {
  assert.deepEqual([" 5,5 ", "5.5", "10", "3 s"].map(m.aMilisegundos), [5500, 5500, 10000, 3000])
  for (const malo of ["", "abc", "0", "-2", "Infinity"]) assert.equal(m.aMilisegundos(malo), null, malo)
})
