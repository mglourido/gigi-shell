// Listas de apps escritas por el usuario (No molestar automático, pausa de la luz nocturna).
import { test } from "node:test"
import assert from "node:assert/strict"
import { algunaVentanaCoincide, claseCoincide } from "../../../../ags/servicios/ventanas/coincidenciaClases.ts"

test("casa por subcadena, sin distinguir mayúsculas, con la clase actual o la inicial", () => {
  const juego = { class: "Lanzador", initialClass: "steam_app_42" }
  assert.equal(claseCoincide(juego, ["STEAM"]), true)
  assert.equal(claseCoincide(juego, [" lanza "]), true)
  assert.equal(claseCoincide({ initial_class: "mpv" }, ["mpv"]), true)
  assert.equal(claseCoincide(juego, ["mpv"]), false)
})

test("una entrada vacía o una ventana sin clase no casan con todo", () => {
  assert.equal(claseCoincide({ class: "kitty" }, ["", "   "]), false)
  assert.equal(claseCoincide({ class: "" }, ["kitty"]), false)
  assert.equal(claseCoincide(null, ["kitty"]), false)
  assert.equal(claseCoincide({ class: "kitty" }, null), false)
  assert.equal(algunaVentanaCoincide([null, { class: "kitty" }], ["kit"]), true)
  assert.equal(algunaVentanaCoincide(null, ["kit"]), false)
})
