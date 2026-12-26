// El horario de luz y brillo de Ajustes: qué regla se guarda al editar cada campo, y el reloj que
// solo corre mientras alguien lo mira.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, porClase, pulsar } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { relojes } from "../../../servicios/energia/_falsos.ts"

const [nightRules, ponerReglas] = createState([] as any[])
const [nightRulesEnabled] = createState(false)
const [idModoActivo] = createState(null)
const guardadas: any[][] = []

const m = sinAgs ? null : await cargarTsx("ags/modulos/ajustes/pantalla/HorarioPantalla.tsx", {
  dobles: {
    "ags/servicios/pantalla/service": {
      nightRules, nightRulesEnabled, idModoActivo,
      setNightRulesAndSave: (r: any[]) => { guardadas.push(r); ponerReglas(r) },
    },
  },
})

function fila() {
  ponerReglas([{ start: "08:00", end: null, temp: 4000 }, { start: "22:15", end: "23:00" }])
  guardadas.length = 0
  const w = m.default({ regla: nightRules()[0], indice: createState(0)[0] })
  const nodos = arbol(w)
  // En pantalla: inicio (h, min) y fin (h, min).
  const [hInicio, mInicio, hFin, mFin] = nodos.filter((n) => n.tipo === "CampoNumerico")
  const selector = nodos.find((n) => n.tipo === "SelectorRegla")
  return { w, hInicio, mInicio, hFin, mFin, selector, borrar: porClase(w, "sp-rule-del")[0] }
}

test("editar una hora guarda solo esa regla, con dos cifras", { skip: sinAgs }, () => {
  const f = fila()
  f.hInicio.props.alConfirmar(7)
  f.mInicio.props.alConfirmar(5)
  assert.deepEqual(nightRules(), [{ start: "07:05", end: null, temp: 4000 }, { start: "22:15", end: "23:00" }])
  assert.equal(guardadas.length, 2)
})

test("«hasta» propone ocho horas después y «en adelante» quita el fin", { skip: sinAgs }, () => {
  const f = fila()
  f.selector.props.alSeleccionar("range")
  assert.equal(nightRules()[0].end, "16:00")
  f.mFin.props.alConfirmar(30)
  f.hFin.props.alConfirmar(1)
  assert.equal(nightRules()[0].end, "01:30")
  f.selector.props.alSeleccionar("open")
  assert.equal(nightRules()[0].end, null)
})

test("borrar quita esa regla y solo esa", { skip: sinAgs }, () => {
  pulsar(fila().borrar)
  assert.deepEqual(nightRules(), [{ start: "22:15", end: "23:00" }])
})

test("el reloj del horario es uno y para cuando el último lo suelta", { skip: sinAgs }, () => {
  relojes.clear()
  m.adquirirRelojHorario()
  m.adquirirRelojHorario()
  assert.equal(relojes.size, 1)
  m.liberarRelojHorario()
  assert.equal(relojes.size, 1)
  m.liberarRelojHorario()
  m.liberarRelojHorario()
  assert.equal(relojes.size, 0)
  m.adquirirRelojHorario()
  assert.equal(relojes.size, 1)
})
