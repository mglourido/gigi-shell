// El indicador de modo con clic derecho para apagarlo, y la ranura que monta y desmonta indicadores.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, textos, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, deTipo, espia } from "../../_dobles.ts"

const [activo, poner] = createState(true)
let modo: any, ranura: any
if (!sinAgs) {
  const dobles = {
    "ags/gtk4": { Gdk: { BUTTON_SECONDARY: 3 } },
    "ags/modulos/barra/componentes/tituloBarra": { tituloBarra: (w: any, f: unknown) => { w.titulo = f } },
  }
  modo = await cargarTsx("ags/modulos/barra/componentes/IndicadorModo.tsx", { dobles })
  ranura = await cargarTsx("ags/modulos/barra/componentes/RanuraCondicionalBarra.tsx", { dobles })
}

test("el clic derecho desactiva el modo solo si está activo y no llega al botón de debajo", { skip: sinAgs }, () => {
  const w = modo.default({ activo, icono: "X", clase: "c", titulo: "Modo", alDesactivar: espia("desactivar") })
  const clic = deTipo(w, "Gtk.GestureClick")[0]
  let reclamados = 0
  const gesto = { set_state: () => { reclamados++ } }
  assert.equal(w.props.visible(), true)
  assert.equal(w.titulo, "Modo")
  clic.props.onPressed(gesto)
  poner(false)
  assert.equal(w.props.visible(), false)
  clic.props.onPressed(gesto)
  assert.deepEqual(anotado(), [["desactivar"]])
  assert.equal(reclamados, 2)
})

test("la ranura solo construye el indicador mientras el estado está activo", { skip: sinAgs }, () => {
  poner(false)
  let construidos = 0
  const w = ranura.default({ estado: activo, construir: () => { construidos++; const h = widget("label"); h.props.label = "dentro"; return h } })
  assert.equal(w.props.visible(), false)
  assert.deepEqual(textos(w, false), [])
  poner(true)
  assert.equal(w.props.visible(), true)
  assert.deepEqual(textos(w, false), ["dentro"])
  arbol(w)
  assert.equal(construidos, 1, "no reconstruye mientras el estado no cambie")
  poner(false)
  assert.deepEqual(textos(w, false), [])
})
