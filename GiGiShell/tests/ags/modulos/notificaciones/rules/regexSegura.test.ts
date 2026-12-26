import test from "node:test"
import assert from "node:assert/strict"
import { esRegexPeligrosa, regexSegura } from "../../../../../ags/modulos/notificaciones/rules/regexSegura.ts"

test("detecta los cuantificadores anidados que congelan el shell", () => {
  for (const patron of ["(a+)+$", "(x*)*", "(a+){2,}", "(a+){10}", "(?:\\w+\\s?)*$", "((a+))+", "((ab)*c)+", "(a{2,})+"]) {
    assert.equal(esRegexPeligrosa(patron), true, patron)
    assert.equal(regexSegura(patron, true), null, patron)
  }
})

test("no rechaza las expresiones corrientes", () => {
  for (const patron of ["\\d+(\\.\\d+)?", "(foo|bar)+", "[(a+)]+", "\\(a+\\)+", "^(?!system$)", "(a+)?b*", "RAM.*\\d+MB"]) {
    assert.equal(esRegexPeligrosa(patron), false, patron)
    assert.notEqual(regexSegura(patron, true), null, patron)
  }
})

test("una expresión inválida da null, también al repetirla desde la caché", () => {
  assert.equal(regexSegura("[", true), null)
  assert.equal(regexSegura("[", true), null)
  assert.equal(regexSegura("abc", true)!.flags, "i")
  assert.equal(regexSegura("abc", false)!.flags, "")
})

test("lo que va entre corchetes no cuenta, aunque lleve corchetes o paréntesis", () => {
  for (const patron of ["([+])+", "([^]+])+", "([\\]+])+", "([^)*])+"]) assert.equal(esRegexPeligrosa(patron), false, patron)
  for (const patron of ["([a])(b+)+", "([\\]]a+)+", "(((ab)+)c)+"]) assert.equal(esRegexPeligrosa(patron), true, patron)
})
