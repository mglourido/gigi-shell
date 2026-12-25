// Elegir mal el camino de la hibernación es un fallo mudo: un listener posterior a la suspensión
// no se dispara nunca.
import { test } from "node:test"
import assert from "node:assert/strict"
import { planificar } from "../../../../ags/servicios/energia/planHibernacion.ts"

const hib = (totalSeconds: number, enabled = true) => ({ enabled, totalSeconds })
const susp = (timeout: number, enabled = true) => ({ timeout, enabled })

test("con suspensión antes: systemd espera la RESTA y el listener queda apagado", () => {
  assert.deepEqual(planificar(hib(3000), susp(1200)),
    { modo: "retardo", retardo: 1800, listener: { timeout: 3000, enabled: false } })
})

test("sin suspensión, o hibernar antes o a la vez: lo hace el listener", () => {
  for (const s of [susp(1200, false), susp(3000), susp(4000)]) {
    assert.deepEqual(planificar(hib(3000), s),
      { modo: "listener", retardo: 0, listener: { timeout: 3000, enabled: true } })
  }
})

test("desactivada: sin retardo ni listener, conservando el número", () => {
  assert.deepEqual(planificar(hib(3000, false), susp(1200)),
    { modo: "listener", retardo: 0, listener: { timeout: 3000, enabled: false } })
})
