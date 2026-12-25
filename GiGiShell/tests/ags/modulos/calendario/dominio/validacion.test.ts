import { test } from "node:test"
import assert from "node:assert/strict"
import { errorDeCampo, validarEvento } from "../../../../../ags/modulos/calendario/dominio/validacion.ts"
import { evento } from "./_evento.ts"

const campos = (inicio: string, fin: string, extra = {}) =>
  validarEvento(evento("x", inicio, fin, extra)).map((e) => e.campo)

test("un día completo de un solo día vale; con hora, duración cero no", () => {
  assert.deepEqual(campos("2027-01-05", "2027-01-05"), [])
  assert.deepEqual(campos("2027-01-05 10:00", "2027-01-05 10:00"), ["fin"])
  assert.deepEqual(campos("2027-01-05 10:00", "2027-01-05 09:00"), ["fin"])
  // Cruza la medianoche y el año: la hora de fin menor es correcta.
  assert.deepEqual(campos("2026-12-31 23:00", "2027-01-01 01:00"), [])
})

test("título en blanco, fechas imposibles u orden invertido", () => {
  assert.deepEqual(campos("2027-01-05", "2027-01-05", { titulo: "   " }), ["titulo"])
  assert.deepEqual(campos("2027-02-29", "2027-03-01"), ["inicio"])
  assert.deepEqual(campos("2027-01-05", "2027-01-04"), ["fin"])
  const sinHoras = validarEvento(evento("x", "2027-01-05", "2027-01-05", { todoElDia: false }))
  assert.equal(errorDeCampo(sinHoras, "inicio"), "Hora de inicio no válida")
  assert.equal(errorDeCampo(sinHoras, "titulo"), null)
})
