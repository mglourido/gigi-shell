// SUPER+Tab: mantener, fijar con dos toques y cerrar.
import { test } from "node:test"
import assert from "node:assert/strict"
import { transicion, type EstadoCierre, type EventoCierre } from "../../../../ags/modulos/vista-escritorios/cierre.ts"

function recorrer(...eventos: EventoCierre[]) {
  let estado: EstadoCierre = "cerrado"
  const acciones: string[] = []
  for (const e of eventos) { const p = transicion(estado, e); estado = p.estado; acciones.push(...p.acciones) }
  return [estado, acciones.join(" ")]
}

test("mantener SUPER abre y soltarlo cierra", () => {
  assert.deepEqual(recorrer("tab", "tab", "soltarSuper"), ["cerrado", "abrir cerrar"])
})

test("dos toques de Tab lo fijan; soltar SUPER ya no cierra", () => {
  assert.deepEqual(recorrer("tab", "soltarTab", "tab", "soltarTab", "soltarSuper"), ["fijado", "abrir armar cancelar"])
})

test("un toque suelto se cierra al vencer el plazo o al soltar SUPER", () => {
  assert.deepEqual(recorrer("tab", "soltarTab", "expira"), ["cerrado", "abrir armar cerrar"])
  assert.deepEqual(recorrer("tab", "soltarTab", "soltarSuper"), ["cerrado", "abrir armar cancelar cerrar"])
})

test("fijado, otros dos toques lo cierran; uno solo vuelve a fijado", () => {
  const fijar: EventoCierre[] = ["tab", "soltarTab", "tab"]
  assert.equal(recorrer(...fijar, "tab", "tab")[0], "cerrado")
  assert.equal(recorrer(...fijar, "tab", "expira")[0], "fijado")
})

test("«cerrar» vale desde cualquier estado y cerrado solo lo abre Tab", () => {
  for (const previos of [["tab"], ["tab", "soltarTab"], ["tab", "soltarTab", "tab"]] as EventoCierre[][]) {
    assert.equal(recorrer(...previos, "cerrar")[0], "cerrado")
  }
  assert.deepEqual(recorrer("soltarTab", "soltarSuper", "expira", "cerrar"), ["cerrado", ""])
})
