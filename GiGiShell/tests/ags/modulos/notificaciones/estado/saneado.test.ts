import test from "node:test"
import assert from "node:assert/strict"
import {
  mismaForma, perderiaAlgo, sanearHistorial, sanearMapaObjetos, sanearNotificaciones, sanearOverrides,
} from "../../../../../ags/modulos/notificaciones/estado/saneado.ts"

test("un JSON válido con otra forma cuenta como ilegible", () => {
  for (const leido of [null, [], "x", 3]) assert.equal(mismaForma(leido, {}), false)
  assert.equal(mismaForma({}, {}), true)
})

test("un historial roto pierde solo las entradas irrecuperables y sale completo", () => {
  const [a, b, ...resto] = sanearNotificaciones([
    null, 3, "x", [], {}, { id: "7" }, { id: Number.NaN },
    { id: 1, summary: 5, body: null, timestamp: "ayer", urgency: "alta", meta: 3, actions: "no" },
    { id: 2, appName: "Editor", summary: "Hola", actions: [null, { id: 4 }, { id: "abrir" }], meta: { lifetime: "eterna", expiresAt: "mañana", matchedRules: [1, "r"] } },
  ], 500) as any[]
  assert.equal(resto.length, 0)
  assert.deepEqual([a.id, a.summary, a.body, a.timestamp, a.urgency, a.actions], [1, "", "", 500, 1, []])
  assert.equal(a.meta.lifetime, "persistent")
  assert.deepEqual(b.actions, [{ id: "abrir", label: "abrir" }])
  assert.deepEqual([b.meta.lifetime, b.meta.expiresAt, b.meta.matchedRules, b.meta.dedupKey], ["persistent", undefined, ["r"], "editor hola"])
  assert.deepEqual(sanearNotificaciones({ no: "lista" }, 500), [])
})

test("los ajustes por app y «Detectadas» descartan lo que no tiene forma", () => {
  assert.deepEqual(sanearMapaObjetos({ A: { muted: true }, B: null, C: 4 }), { A: { muted: true } })
  assert.deepEqual(sanearMapaObjetos(null), {})
  const [e, ...resto] = sanearHistorial([{ app: "x" }, null, { dedupKey: "k", count: -3, lastSeen: "?" }], 900) as any[]
  assert.equal(resto.length, 0)
  assert.deepEqual([e.count, e.firstSeen, e.lastSeen, e.summary], [1, 900, 900, ""])
})

test("perderiaAlgo: solo cuenta lo escrito que el guardado tiraría o cambiaría", () => {
  // Lo vacío se puede omitir: el saneado lo hace con ficheros correctos.
  for (const [leido, limpio] of [
    [{ a: false, b: [], c: {}, d: "", e: null }, {}],
    [{ a: 1 }, { a: 1, anadido: true }],
    [[{ x: "y" }], [{ x: "y", id: "z" }]],
  ]) assert.equal(perderiaAlgo(leido, limpio), false, JSON.stringify(leido))
  for (const [leido, limpio] of [
    [{ a: 1 }, {}],
    [{ a: "1" }, { a: 1 }],
    [{ a: true }, { a: false }],
    [[1, null], [1]],
    [{ a: { b: "x" } }, { a: "x" }],
    [["a", "a"], ["a"]],
  ]) assert.equal(perderiaAlgo(leido, limpio), true, JSON.stringify(leido))
})

test("lo válido se conserva al releer: adjunto, efectos en la meta y overrides del usuario", () => {
  const [n] = sanearNotificaciones([{ id: 1, archivo: "/tmp/adjunto-inventado.png", meta: { muteAudio: true } }], 1) as any[]
  assert.equal(n.archivo, "/tmp/adjunto-inventado.png")
  assert.deepEqual([n.meta.muteAudio, n.meta.noHistory, n.meta.dontShow], [true, false, false])
  const override = { name: "Mío", enabled: false, stopOnMatch: true, priority: 7 }
  assert.deepEqual(sanearOverrides({ r: { ...override, id: "otra", source: "user" } }), { r: override })
  assert.deepEqual(sanearOverrides({ r: { name: 3, priority: Number.NaN, enabled: "no" } }), { r: {} })
})
