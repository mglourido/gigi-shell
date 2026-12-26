// Los campos de duración de los popups: se escriben en segundos (con coma o punto) y se guardan en ms.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, deTipo } from "../../_dobles.ts"
import { ajustes } from "../_comunes.ts"

const prefs = ajustes({ popupDuracionNormalMs: 5000, popupDuracionSistemaMs: 4000, popupDuracionAccionesMs: 10000 })

const m = sinAgs ? null : await cargarTsx("ags/modulos/ajustes/personalizacion/AjusteDuracionPopups.tsx", {
  exportar: ["aSegundos", "aMilisegundos"],
  dobles: { "ags/modulos/ajustes/preferences": prefs },
})

test("enseña segundos con coma, sin decimales cuando son redondos", { skip: sinAgs }, () => {
  assert.deepEqual([10000, 5500, 1234].map(m.aSegundos), ["10", "5,5", "1,2"])
})

test("lee coma o punto, y rechaza lo que no sea un tiempo positivo", { skip: sinAgs }, () => {
  assert.deepEqual([" 5,5 ", "5.5", "10", "3 s"].map(m.aMilisegundos), [5500, 5500, 10000, 3000])
  for (const malo of ["", "abc", "0", "-2", "Infinity"]) assert.equal(m.aMilisegundos(malo), null, malo)
})

test("Guardar e Intro aplican las tres familias; lo ilegible vuelve al valor vigente", { skip: sinAgs }, () => {
  const v = m.default()
  const campos = deTipo(v, "entry")
  assert.deepEqual(campos.map((c) => c.get_text()), ["5", "4", "10"])
  anotado()
  const escribir = (a: string, b: string, c: string) => [a, b, c].forEach((x, i) => campos[i].set_text(x))
  escribir("7,5", "abc", "12")
  pulsar(porClase(v, "sp-add-rule")[0])
  assert.deepEqual(anotado(), [["setPopupDuracionNormalMs", 7500], ["setPopupDuracionAccionesMs", 12000]])
  assert.deepEqual(campos.map((c) => c.get_text()), ["7,5", "4", "12"])
  escribir("8", "3", "9")
  campos[1].props.onActivate()
  assert.deepEqual(anotado().map((a) => a[1]), [8000, 3000, 9000])
})
