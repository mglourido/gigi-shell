import test from "node:test"
import assert from "node:assert/strict"
import { blankRule, ruleFromHistoryEntry, summarizeRule } from "../../../../../ags/modulos/notificaciones/settings/ruleFactory.ts"
import { matchInput } from "../../../../../ags/modulos/notificaciones/rules/match.ts"

const n = (appName: string, summary: string, body: string) => ({ appName, summary, body, urgency: 1 })

test("la regla creada desde una entrada casa con esa notificación y no con otra variante", () => {
  const raro = "¿Listo? (a+)+ [x] $1"
  const r = ruleFromHistoryEntry("user.1", { app: "Chat", summary: raro, sampleBody: "línea 1\nlínea 2" })
  assert.equal(matchInput(r.match, n("Chat", raro, "línea 1\nlínea 2")), true)
  assert.equal(matchInput(r.match, n("Chat", raro, "otra cosa")), false)
  assert.equal(matchInput(r.match, n("Chat 2", raro, "línea 1\nlínea 2")), false)
  assert.deepEqual(r.effects, {})
  assert.deepEqual([r.id, r.enabled, r.source], ["user.1", true, "user"])
  assert.deepEqual([blankRule("user.2").enabled, blankRule("user.2").source], [true, "user"])
})

test("sin cuerpo no lo exige, y el nombre se acorta", () => {
  const r = ruleFromHistoryEntry("user.1", { app: "Chat", summary: "x".repeat(200), sampleBody: "" })
  assert.equal("body" in r.match, false)
  assert.equal(r.name.length, 60)
})

test("el resumen se lee entero: vacío, con todo y con un aviso del sistema", () => {
  const casos = [
    blankRule("user.1"),
    { match: { app: { op: "contains", value: "chat" }, event: { op: "equals", value: "a.b" }, source: { op: "equals", value: "system" } },
      effects: { lifetime: "timed", rewrite: { appName: "" }, soundFile: "/a/b/campana.oga", conditions: ["battery-resolved", "desconocida"] } },
    { match: {}, effects: { suppress: false, conditions: [] } },
  ]
  for (const caso of casos) assert.doesNotMatch(summarizeRule(caso as any), /undefined|\{\{|NaN|object Object/)
  const texto = summarizeRule(casos[1] as any)
  assert.match(texto, /chat.*a\.b/)
  assert.match(texto, /campana\.oga/)
  assert.doesNotMatch(texto, /\/a\/b/)
  assert.equal(summarizeRule(casos[0]), summarizeRule(casos[2] as any))
})
