import { test } from "node:test"
import assert from "node:assert/strict"
import { interpretarDeteccion, interpretarSalida } from "../../../../../ags/modulos/orion/data/uninstall.parse.ts"

test("detección: solo confirmar:false evita preguntar", () => {
  assert.equal(interpretarDeteccion('{"confirmar":false,"etiqueta":"Paquete","aviso":""}').confirmar, false)
  assert.equal(interpretarDeteccion('{"confirmar":true}').confirmar, true)
  assert.equal(interpretarDeteccion('{"metodo":"manual"}').confirmar, true)
  assert.equal(interpretarDeteccion('{"confirmar":"false"}').confirmar, true)
  assert.equal(interpretarDeteccion("").confirmar, true)
  assert.equal(interpretarDeteccion("basura").confirmar, true)
  assert.equal(interpretarDeteccion("null").confirmar, true)
})

test("detección: etiqueta y aviso", () => {
  const d = interpretarDeteccion('{"confirmar":true,"etiqueta":"Flatpak","aviso":"ojo"}')
  assert.deepEqual(d, { confirmar: true, etiqueta: "Flatpak", aviso: "ojo" })
  assert.deepEqual(interpretarDeteccion('{"etiqueta":3}'), { confirmar: true, etiqueta: "", aviso: "" })
})

test("salida: sigue igual", () => {
  assert.equal(interpretarSalida("ok"), "ok")
  assert.equal(interpretarSalida("cancelado\n"), "cancelado")
  assert.equal(interpretarSalida("x"), "error")
})
