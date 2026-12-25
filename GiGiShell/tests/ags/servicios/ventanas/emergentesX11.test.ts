// Los menús X11 llegan como ventanas normales con la clase de su padre: sin filtrarlos la barra
// pinta iconos duplicados. Solo se descartan si cumplen las tres condiciones.
import { test } from "node:test"
import assert from "node:assert/strict"
import { esVentanaEmergenteX11, filtrarVentanasDeUsuario } from "../../../../ags/servicios/ventanas/emergentesX11.ts"

const menu = { xwayland: true, floating: true, title: "", initialTitle: "" }

test("solo es emergente si es X11, flotante y sin título ni título inicial", () => {
  assert.equal(esVentanaEmergenteX11(menu), true)
  assert.equal(esVentanaEmergenteX11({ ...menu, title: "  ", initialTitle: null }), true)
  for (const real of [
    { ...menu, xwayland: false }, { ...menu, floating: false }, { ...menu, title: "Ajustes" },
    { ...menu, initialTitle: "Ajustes" }, { ...menu, initialTitle: undefined, initial_title: "Ajustes" },
  ]) assert.equal(esVentanaEmergenteX11(real), false, JSON.stringify(real))
})

test("el filtro admite listas vacías y conserva el orden", () => {
  const a = { title: "a" }, b = { title: "b" }
  assert.deepEqual(filtrarVentanasDeUsuario([a, menu, b]), [a, b])
  assert.deepEqual(filtrarVentanasDeUsuario(null), [])
})
