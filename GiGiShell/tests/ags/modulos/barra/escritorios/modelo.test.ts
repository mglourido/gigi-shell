// La barra solo se repinta si cambia lo que se ve: si la firma se queda corta, no se actualiza;
// si incluye de más, se reconstruyen todos los botones a cada cruce del ratón.
import { test } from "node:test"
import assert from "node:assert/strict"
import { claseAplicacionCssSegura, etiquetaEscritorio, sonEscritoriosEquivalentes } from "../../../../../ags/modulos/barra/escritorios/modelo.ts"

const cliente = () => ({ direccion: "a", claseAplicacion: "app", icono: "x", iconoGio: null, esGlifo: true, tamano: 18, flotante: false, descripcion: () => "" })
const lista = (cambios: object = {}, nombre = "1") => [{ id: 1, nombre, enfocar: () => {}, clientes: [{ ...cliente(), ...cambios }] }]

test("las clausuras nuevas no cuentan; lo visible sí", () => {
  assert.ok(sonEscritoriosEquivalentes(lista(), lista({ descripcion: () => "otra" })))
  for (const cambio of [{ direccion: "b" }, { icono: "y" }, { flotante: true }, { tamano: 20 }, { esGlifo: false }, { iconoGio: {} }]) {
    assert.ok(!sonEscritoriosEquivalentes(lista(), lista(cambio)), JSON.stringify(cambio))
  }
  assert.ok(!sonEscritoriosEquivalentes(lista(), lista({}, "special:x")))
  assert.ok(!sonEscritoriosEquivalentes(lista(), []))
})

test("etiqueta del especial y clase CSS segura", () => {
  assert.equal(etiquetaEscritorio(-98), "0")
  assert.equal(etiquetaEscritorio(12), "12")
  assert.equal(claseAplicacionCssSegura("Org.Algo App"), "org-algo-app")
  assert.equal(claseAplicacionCssSegura("«»"), "app")
})
