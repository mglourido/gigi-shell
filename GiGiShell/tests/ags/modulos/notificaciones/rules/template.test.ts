import test from "node:test"
import assert from "node:assert/strict"
import { applyTemplate } from "../../../../../ags/modulos/notificaciones/rules/template.ts"
import { buildNotifFields, NOTIF_FIELDS } from "../../../../../ags/modulos/notificaciones/rules/notifFields.ts"

test("rellena los campos conocidos y deja literales los demás", () => {
  assert.equal(applyTemplate("{a}-{a}-{b}-{toString}", { a: "1" }), "1-1-{b}-{toString}")
  assert.equal(applyTemplate("{a}", { a: "$& {a}" }), "$& {a}")
  assert.equal(applyTemplate("", { a: "1" }), "")
})

test("todos los campos que anuncia el editor existen, aunque la notificación venga vacía", () => {
  const campos = buildNotifFields({}, new Date(2026, 0, 1, 9, 5).getTime())
  for (const { key } of NOTIF_FIELDS) assert.equal(typeof campos[key], "string", key)
  assert.equal(campos.app, "")
  assert.equal(campos.urgencyName, "normal")
  assert.equal(campos.time, "09:05")
})

test("un hint de la app no puede suplantar los campos propios", () => {
  const campos = buildNotifFields({ summary: "real", urgency: 2 }, 0, { summary: "falso", categoria: "im" })
  assert.equal(campos.summary, "real")
  assert.equal(campos.categoria, "im")
  assert.equal(campos.urgencyName, "urgente")
})
