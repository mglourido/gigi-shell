import { test } from "node:test"
import assert from "node:assert/strict"
import { pasoConfigAhorro, perfilDeseado } from "../../../../ags/servicios/energia/tlpPerfilCalculo.ts"

test("perfil: gaming manda sobre ahorro; SAV solo en ahorro y con su interruptor", () => {
  assert.equal(perfilDeseado({ gaming: true, ahorro: true, savEnAhorro: true }), "ac")
  assert.equal(perfilDeseado({ gaming: false, ahorro: true, savEnAhorro: true }), "sav")
  assert.equal(perfilDeseado({ gaming: false, ahorro: true, savEnAhorro: false }), "auto")
  assert.equal(perfilDeseado({ gaming: false, ahorro: false, savEnAhorro: true }), "auto")
})

test("al entrar apunta lo que había y pide ahorro, una sola vez", () => {
  assert.deepEqual(pasoConfigAhorro(true, null, "normal"), { previo: "normal", aplicar: "ahorro" })
  // Cambio manual a "normal" durante el ahorro: no se vuelve a imponer.
  assert.deepEqual(pasoConfigAhorro(true, "normal", "normal"), { previo: "normal", aplicar: null })
})

test("al salir restaura solo si sigue puesto lo que pusimos", () => {
  assert.deepEqual(pasoConfigAhorro(false, "normal", "ahorro"), { previo: null, aplicar: "normal" })
  assert.deepEqual(pasoConfigAhorro(false, "normal", "normal"), { previo: null, aplicar: null })
  assert.deepEqual(pasoConfigAhorro(false, null, "ahorro"), { previo: null, aplicar: null })
})

test("si ya estaba en ahorro por elección del usuario, no se toca al entrar ni al salir", () => {
  assert.deepEqual(pasoConfigAhorro(true, null, "ahorro"), { previo: "ahorro", aplicar: null })
  assert.deepEqual(pasoConfigAhorro(false, "ahorro", "ahorro"), { previo: null, aplicar: null })
})
