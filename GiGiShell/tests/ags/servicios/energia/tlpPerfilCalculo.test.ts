import { test } from "node:test"
import assert from "node:assert/strict"
import { perfilDeseado } from "../../../../ags/servicios/energia/tlpPerfilCalculo.ts"

test("perfil: gaming manda sobre ahorro; SAV solo en ahorro y con su interruptor", () => {
  assert.equal(perfilDeseado({ gaming: true, ahorro: true, savEnAhorro: true }), "ac")
  assert.equal(perfilDeseado({ gaming: false, ahorro: true, savEnAhorro: true }), "sav")
  assert.equal(perfilDeseado({ gaming: false, ahorro: true, savEnAhorro: false }), "auto")
  assert.equal(perfilDeseado({ gaming: false, ahorro: false, savEnAhorro: true }), "auto")
})
