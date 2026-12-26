// Ajustes > Energía > inactividad en ahorro: las tres filas solo salen con el interruptor maestro, y
// cada cambio guarda los tres tiempos.
import assert from "node:assert/strict"
import test from "node:test"
import { pulsar, textos } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, desmontar } from "../../_dobles.ts"
import { ajustes, alternar, cargarComunes, junto } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/energia.json" with { type: "json" }
import p from "../../../../../ags/textos/ajustes/pantalla.json" with { type: "json" }

const prefs = ajustes({
  idleOverrideInPowerSave: false, idleDpmsAhorro: { min: 2, on: true },
  idleLockAhorro: { min: 3, on: true }, idleSuspendAhorro: { min: 1, on: false },
})

let m: any
if (!sinAgs) {
  const comunes = await cargarComunes({ "ags/servicios/energia/powerState": { ...prefs } })
  const Fila = await cargarTsx("ags/modulos/ajustes/pantalla/FilaInactividad.tsx", { dobles: comunes })
  m = await cargarTsx("ags/modulos/ajustes/energia/InactividadAhorro.tsx", {
    dobles: { ...comunes, "ags/modulos/ajustes/pantalla/FilaInactividad": Fila },
  })
}

test("maestro y filas: cada cambio guarda los tres tiempos", { skip: sinAgs }, () => {
  const v = m.default()
  anotado()
  const { apagarPantalla, bloquear, suspender } = p.suspension
  assert.equal(textos(v).includes(bloquear), false)
  alternar(v, t.inactividadAhorro.titulo)
  assert.deepEqual(anotado(), [["setIdleOverrideInPowerSave", true]])
  assert.ok(textos(v).includes(bloquear))
  const tres = (dpms: object, lock: object, susp: object) => [
    ["setIdleDpmsAhorro", dpms], ["setIdleLockAhorro", lock], ["setIdleSuspendAhorro", susp]]
  const paso = (fila: string, signo: string) =>
    pulsar(junto(v, fila, (n) => n.props.onClicked !== undefined && textos(n, false).includes(signo)))
  paso(apagarPantalla, "+")
  assert.deepEqual(anotado(), tres({ min: 3, on: true }, { min: 3, on: true }, { min: 1, on: false }))
  paso(bloquear, "−")
  assert.deepEqual(anotado()[1], ["setIdleLockAhorro", { min: 2, on: true }])
  alternar(v, suspender)
  paso(suspender, "−")
  assert.deepEqual(anotado().slice(-1), [["setIdleSuspendAhorro", { min: 1, on: true }]], "nunca baja de 1 min")
  alternar(v, apagarPantalla)
  assert.deepEqual(anotado()[0], ["setIdleDpmsAhorro", { min: 3, on: false }])
  desmontar()
})
