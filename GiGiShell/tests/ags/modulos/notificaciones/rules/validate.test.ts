import test from "node:test"
import assert from "node:assert/strict"
import { validateRule } from "../../../../../ags/modulos/notificaciones/rules/validate.ts"
import type { NotifRule } from "../../../../../ags/modulos/notificaciones/rules/types.ts"

const errores = (match: unknown, effects: unknown = {}) => validateRule({ match, effects } as NotifRule)

test("una regla correcta se puede guardar", () => {
  assert.deepEqual(errores(
    { app: { op: "regex", value: "^chat" } },
    { lifetime: "timed", ttlMs: 1000, color: "#abc", style: "dunst", popupMs: 3000, soundFile: "~/a.oga" },
  ), [])
})

test("no deja guardar lo que luego no haría nada o congelaría el shell", () => {
  const casos: [unknown, unknown][] = [
    [{ app: { op: "regex", value: "(" } }, {}],
    [{ body: { op: "regex", value: "(a+)+$" } }, {}],
    [{}, { lifetime: "timed" }],
    [{}, { lifetime: "timed", ttlMs: 0 }],
    [{}, { color: "rojo" }],
    [{}, { style: "otro" }],
    [{}, { popupMs: -1 }],
    [{}, { soundFile: "campana.oga" }],
  ]
  for (const [match, effects] of casos) {
    const salida = errores(match, effects)
    assert.equal(salida.length, 1, JSON.stringify([match, effects]))
    assert.doesNotMatch(salida[0], /\{\{|undefined/)
  }
})
