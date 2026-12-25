import test from "node:test"
import assert from "node:assert/strict"
import { PopupBurstGuard } from "../../../../../ags/modulos/notificaciones/popup/rafaga.ts"
import { canFitPopup } from "../../../../../ags/modulos/notificaciones/popup/disposicion.ts"

test("la ráfaga salta al pasar el umbral, cuenta hasta cerrarse y vuelve a cero", () => {
  const guarda = new PopupBurstGuard(3, 1000)
  for (let t = 0; t < 3; t++) assert.equal(guarda.record(t).bursting, false)
  assert.deepEqual(guarda.record(3), { bursting: true, triggered: true, count: 4 })
  // Ya en ráfaga no importa la ventana: sigue sumando hasta `finish`.
  assert.deepEqual(guarda.record(60_000), { bursting: true, triggered: false, count: 5 })
  assert.equal(guarda.finish(), 5)
  assert.deepEqual(guarda.record(60_001), { bursting: false, triggered: false, count: 1 })
})

test("lo que llega espaciado no es ráfaga", () => {
  const guarda = new PopupBurstGuard(3, 1000)
  for (let t = 0; t < 20_000; t += 600) assert.equal(guarda.record(t).bursting, false)
})

test("la pila admite siempre una, respeta altura y tope, y garantiza tres", () => {
  const cabe = (visibles: number[], alto: number, disponible = 1000) =>
    canFitPopup(visibles, alto, disponible, 5, 8, 3, 208)
  assert.equal(cabe([], 900, 100), true)
  assert.equal(cabe([64], 64, 100), false)
  assert.equal(cabe([120, 120], 120), true)   // tercera garantizada aunque pase del presupuesto
  assert.equal(cabe([64, 64, 64], 64), false) // la cuarta ya no
  assert.equal(cabe([30, 30, 30], 30), true)
  assert.equal(cabe([10, 10, 10, 10, 10], 10), false)
})
