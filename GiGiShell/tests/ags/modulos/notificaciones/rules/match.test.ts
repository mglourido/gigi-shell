import test from "node:test"
import assert from "node:assert/strict"
import { matchInput, matchString } from "../../../../../ags/modulos/notificaciones/rules/match.ts"
import { MAXIMO_SUJETO_REGEX } from "../../../../../ags/modulos/notificaciones/rules/regexSegura.ts"

test("contiene e igual ignoran mayúsculas salvo que se pida lo contrario", () => {
  assert.equal(matchString({ op: "contains", value: "BATERÍA" }, "Cargando batería"), true)
  assert.equal(matchString({ op: "equals", value: "Chat" }, "chat"), true)
  assert.equal(matchString({ op: "equals", value: "Chat", ci: false }, "chat"), false)
  assert.equal(matchString({ op: "equals", value: "Chat" }, "Chat 2"), false)
})

test("expresiones regulares: casan, y una que no compila no casa ni lanza", () => {
  assert.equal(matchString({ op: "regex", value: "^RAM .*: \\d+MB" }, "ram muy baja: 812MB"), true)
  assert.equal(matchString({ op: "regex", value: "^ram", ci: false }, "RAM"), false)
  assert.equal(matchString({ op: "regex", value: "(sin cerrar" }, "(sin cerrar"), false)
})

test("la expresión solo mira el principio de un texto enorme", () => {
  const relleno = "x".repeat(MAXIMO_SUJETO_REGEX)
  assert.equal(matchString({ op: "regex", value: "final" }, "final" + relleno), true)
  assert.equal(matchString({ op: "regex", value: "final" }, relleno + "final"), false)
})

test("un valor o un operador que no son válidos no casan", () => {
  for (const spec of [undefined, {}, { op: "contains", value: 5 }, { op: "empieza", value: "x" }]) {
    assert.ok(!matchString(spec as any, "x"), JSON.stringify(spec))
  }
})

test("tienen que casar todos los campos rellenados", () => {
  const spec = { app: { op: "equals" as const, value: "chat" }, body: { op: "contains" as const, value: "cena" } }
  const n = { appName: "Chat", summary: "", body: "", urgency: 1 }
  assert.equal(matchInput(spec, { ...n, body: "la cena" }), true)
  assert.equal(matchInput(spec, n), false)
  assert.equal(matchInput({}, n), true)
})
