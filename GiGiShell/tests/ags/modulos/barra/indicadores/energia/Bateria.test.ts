// El icono de batería: sigue nivel y carga, escribe su título solo con el puntero encima y sondea la
// potencia únicamente mientras tanto.
import assert from "node:assert/strict"
import test from "node:test"
import { createState } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { desmontar, deTipo, emisor } from "../../../_dobles.ts"

const bateria = emisor({
  percentage: 0.5, charging: false, isPresent: true, state: 0, timeToEmpty: 3600, timeToFull: 0, energyRate: 8.25,
})
const [refrescar, ponerRefrescar] = createState(true)
let sondeos = 0
let vatios: (v: number) => void = () => {}

const m = sinAgs ? null : await cargarTsx("ags/modulos/barra/indicadores/energia/Bateria.tsx", {
  dobles: {
    "gi://AstalBattery": { default: { get_default: () => bateria, State: { FULLY_CHARGED: 4 } } },
    "ags/servicios/energia/potenciaBateria": {
      suscribirPotenciaBateria: (fn: (v: number) => void) => { sondeos++; vatios = fn; return () => { sondeos-- } },
    },
    "ags/modulos/barra/componentes/tituloBarra": { tituloBarra: (w: any, f: unknown) => { w.titulo = f } },
    "ags/modulos/barra/componentes/pulso": { pulsar: (w: any, tipo: string) => { w.pulso = tipo } },
  },
})

const segmentos = (w: any): any[] => deTipo(w, "For")[0].hijos
const clases = (w: any) => deTipo(w, "box")[1].props.cssClasses()

test("título, potencia y clases siguen al nivel, la carga y el puntero", { skip: sinAgs }, () => {
  const w = m.default({ visibilidad: { refrescar } })
  assert.equal(w.props.visible(), true)
  assert.equal(sondeos, 0, "sin el puntero no se sondea la potencia")
  const raton = deTipo(w, "Gtk.EventControllerMotion")[0]
  raton.props.onEnter()
  assert.equal(sondeos, 1)
  assert.match(w.titulo(), /50%\n↓ .*\n↓ 8,3 W/)
  vatios(12)
  assert.match(w.titulo(), /↓ 12,0 W/)
  const antes = clases(w)
  bateria.percentage = 0.05
  bateria.avisar("notify::percentage")
  assert.notDeepEqual(clases(w), antes)
  assert.ok(segmentos(w).some((s) => s.pulso === "bateriaBaja"), "batería baja late")
  bateria.charging = true
  bateria.timeToFull = 1800
  bateria.avisar("notify::charging")
  assert.match(w.titulo(), /5%\n↑ .*\n↑ 12,0 W/)
  assert.ok(segmentos(w).some((s) => s.pulso === "carga"))
  bateria.state = 4
  bateria.avisar("notify::state")
  assert.match(w.titulo(), /✓/)
  raton.props.onLeave()
  assert.equal(sondeos, 0)
  raton.props.onEnter()
  ponerRefrescar(false)
  assert.equal(sondeos, 0, "con la barra oculta tampoco")
  ponerRefrescar(true)
  assert.equal(sondeos, 1)
  bateria.isPresent = false
  bateria.avisar("notify::is-present")
  assert.equal(w.props.visible(), false)
  assert.equal(sondeos, 0)
  desmontar()
  assert.equal(bateria.escuchas(), 0)
})
