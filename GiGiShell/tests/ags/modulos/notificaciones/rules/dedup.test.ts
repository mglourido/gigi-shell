import test from "node:test"
import assert from "node:assert/strict"
import { computeDedupKey } from "../../../../../ags/modulos/notificaciones/rules/dedup.ts"

const n = { appName: "Chat", summary: "Ana", body: "Hola", urgency: 1 }

test("la clave distingue según lo que pida la regla, sin mirar mayúsculas", () => {
  assert.equal(computeDedupKey("app", n), computeDedupKey("app", { ...n, summary: "Otro" }))
  assert.equal(computeDedupKey("app+summary", n), computeDedupKey("app+summary", { ...n, appName: "CHAT", body: "x" }))
  assert.notEqual(computeDedupKey("app+summary", n), computeDedupKey("app+summary", { ...n, summary: "Eva" }))
  assert.notEqual(computeDedupKey("app+summary+body", n), computeDedupKey("app+summary+body", { ...n, body: "x" }))
})

test("plantilla propia", () => {
  assert.equal(computeDedupKey({ template: "{app}|{summary}|{nada}" }, n), "chat|ana|{nada}")
})

// El formato se compara con claves ya guardadas en notifications.json y notif-history.json:
// cambiarlo duplica entradas tras actualizar.
test("el formato de la clave guardada no cambia", () => {
  assert.equal(computeDedupKey("app+summary", n), "chat ana")
  assert.equal(computeDedupKey("app+summary+body", n), "chat ana hola")
})
