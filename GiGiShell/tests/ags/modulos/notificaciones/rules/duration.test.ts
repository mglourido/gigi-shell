import test from "node:test"
import assert from "node:assert/strict"
import { formatDuration, parseDuration } from "../../../../../ags/modulos/notificaciones/rules/duration.ts"

test("lee las unidades sueltas y combinadas", () => {
  assert.equal(parseDuration("2d 4h 5min 30s"), 2 * 86_400_000 + 4 * 3_600_000 + 5 * 60_000 + 30_000)
  assert.equal(parseDuration(" 15MIN "), 900_000)
  assert.equal(parseDuration("5m"), 300_000)
  assert.equal(parseDuration("45sec"), 45_000)
})

test("la coma decimal vale lo mismo que el punto", () => {
  assert.equal(parseDuration("1,5h"), 5_400_000)
  assert.equal(parseDuration("1.5h"), 5_400_000)
  assert.equal(parseDuration("1h, 30min"), 5_400_000)
})

test("lo que no se entiende no es una duración", () => {
  for (const mala of ["", "   ", "pronto", "15", "h"]) assert.equal(parseDuration(mala), null, mala)
})

test("lo que formatea se vuelve a leer igual", () => {
  for (const ms of [1000, 90_000, 3_600_000, 90_061_000]) assert.equal(parseDuration(formatDuration(ms)), ms)
  for (const nada of [0, -5, NaN, Infinity]) assert.equal(formatDuration(nada), "")
})
