import test from "node:test"
import assert from "node:assert/strict"
import { compileRules, evaluate } from "../../../../../ags/modulos/notificaciones/rules/engine.ts"
import type { NotifRule, NotifInput } from "../../../../../ags/modulos/notificaciones/rules/types.ts"

const regla = (id: string, extra: Partial<NotifRule> = {}): NotifRule => ({
  id, name: id, enabled: true, priority: 100, source: "user", match: {}, effects: {}, ...extra,
})
const aviso = (extra: Partial<NotifInput> = {}): NotifInput =>
  ({ appName: "Chat", summary: "Hola", body: "Qué tal", urgency: 1, ...extra })
const evaluar = (reglas: NotifRule[], extra: Partial<NotifInput> = {}) =>
  evaluate(aviso(extra), compileRules(reglas), 5000)
const app = (value: string, ci?: boolean) => ({ app: { op: "equals" as const, value, ci } })

test("sin reglas, la notificación se conserva sin efectos", () => {
  const r = evaluar([])
  assert.equal(r.suppress, false)
  assert.deepEqual(r.meta, {
    lifetime: "persistent", clearOnBoot: false, noHistory: false, muteAudio: false, dontShow: false,
    dedupKey: "chat hola", conditions: [], matchedRules: [],
  })
  assert.equal(r.rewrite, undefined)
})

test("cada efecto lo decide la regla más prioritaria que lo fija, venga en el orden que venga", () => {
  const baja = regla("baja", { priority: 10, effects: { color: "#111111", muteAudio: true, popupMs: 3000 } })
  const alta = regla("alta", { priority: 200, match: app("chat"), effects: { color: "#222222", muteAudio: false } })
  for (const reglas of [[baja, alta], [alta, baja]]) {
    const { meta } = evaluar(reglas)
    assert.equal(meta.color, "#222222")
    assert.equal(meta.muteAudio, false)
    assert.equal(meta.popupMs, 3000)
    assert.deepEqual(meta.matchedRules, ["alta", "baja"])
  }
})

test("stopOnMatch corta las reglas de menor prioridad, no las de mayor", () => {
  const { meta } = evaluar([
    regla("alta", { priority: 300, effects: { noHistory: true } }),
    regla("corte", { priority: 200, stopOnMatch: true, effects: { dontShow: true } }),
    regla("baja", { priority: 100, effects: { muteAudio: true } }),
  ])
  assert.deepEqual(meta.matchedRules, ["alta", "corte"])
  assert.equal(meta.muteAudio, false)
})

test("las condiciones se suman y la reescritura se reparte por campo", () => {
  const r = evaluar([
    regla("a", { priority: 200, effects: { conditions: ["battery-resolved"], rewrite: { summary: "A" } } }),
    regla("b", { effects: { conditions: ["battery-resolved", "superseded"], rewrite: { summary: "B", body: "B" } } }),
  ])
  assert.deepEqual(r.meta.conditions, ["battery-resolved", "superseded"])
  assert.deepEqual(r.rewrite, { summary: "A", body: "B" })
})

test("caducidad: solo el ciclo temporal fija fecha, y limpiar al reiniciar se suma al ciclo", () => {
  assert.equal(evaluar([regla("t", { effects: { lifetime: "timed", ttlMs: 60_000 } })]).meta.expiresAt, 65_000)
  assert.equal(evaluar([regla("t", { effects: { ttlMs: 60_000 } })]).meta.expiresAt, undefined)
  assert.equal(evaluar([regla("t", { effects: { lifetime: "timed" } })]).meta.expiresAt, undefined)
  assert.equal(evaluar([regla("c", { effects: { lifetime: "clear-on-boot" } })]).meta.clearOnBoot, true)
})

test("exigir app, aviso u origen: quien no los declara no casa", () => {
  const reglas = [
    regla("aviso", { match: { event: { op: "equals", value: "usb.conectado" } } }),
    regla("sistema", { match: { source: { op: "equals", value: "system" } } }),
    regla("exacta", { match: app("Chat", false) }),
    regla("apagada", { enabled: false }),
  ]
  assert.deepEqual(evaluar(reglas).meta.matchedRules, ["exacta"])
  assert.deepEqual(evaluar(reglas, { appName: "chat" }).meta.matchedRules, [])
  assert.deepEqual(
    evaluar(reglas, { appName: "USB", event: "usb.conectado", source: "system" }).meta.matchedRules,
    ["aviso", "sistema"],
  )
})

test("una regla con aviso y app a la vez exige las dos cosas", () => {
  const reglas = [regla("r", { match: { event: { op: "equals", value: "a.b" }, ...app("USB") } })]
  assert.deepEqual(evaluar(reglas, { appName: "USB", event: "a.b" }).meta.matchedRules, ["r"])
  assert.deepEqual(evaluar(reglas, { appName: "Otra", event: "a.b" }).meta.matchedRules, [])
  assert.deepEqual(evaluar(reglas, { appName: "USB" }).meta.matchedRules, [])
})

test("reglas rotas no tumban el índice", () => {
  const rotas = [null, undefined, regla("sin-match", { match: undefined }), regla("valor", { match: { app: { op: "equals", value: 3 as any } } })]
  assert.deepEqual(evaluar([...rotas as NotifRule[], regla("sana")]).meta.matchedRules, ["sana"])
})

test("el aviso se puede casar por trozo o por expresión, no solo exacto", () => {
  const reglas = [
    regla("trozo", { match: { event: { op: "contains", value: "usb." } } }),
    regla("patron", { match: { event: { op: "regex", value: "conectado$" } } }),
  ]
  assert.deepEqual(evaluar(reglas, { event: "usb.conectado" }).meta.matchedRules.sort(), ["patron", "trozo"])
})
