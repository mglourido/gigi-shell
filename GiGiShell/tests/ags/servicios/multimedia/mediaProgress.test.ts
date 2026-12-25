// Duración y posición tal como las publican AstalMpris (segundos) y MPRIS/playerctl (µs).
import { test } from "node:test"
import assert from "node:assert/strict"
import {
  formatMediaTime, isLiveStreamLength, resolveMediaLengthSeconds, safeMediaPosition,
} from "../../../../ags/servicios/multimedia/mediaProgress.ts"

test("manda la duración en segundos y, si no la hay, la de microsegundos", () => {
  assert.equal(resolveMediaLengthSeconds(200, 999_000_000), 200)
  assert.equal(resolveMediaLengthSeconds(-1, 215_000_000), 215)
  assert.equal(resolveMediaLengthSeconds(0, "180000000"), 180)
  for (const cruda of ["", undefined, null, "basura", 0]) assert.equal(resolveMediaLengthSeconds(-1, cruda), null)
})

test("un directo (duración imposible) no tiene duración y se distingue de no publicarla", () => {
  const gigante = 9223372036854775807n
  assert.equal(resolveMediaLengthSeconds(Number(gigante) / 1e6, gigante), null)
  assert.equal(isLiveStreamLength(-1, gigante), true)
  assert.equal(isLiveStreamLength(100_000, undefined), true)
  assert.equal(isLiveStreamLength(-1, undefined), false)
  assert.equal(isLiveStreamLength(200, 200_000_000), false)
})

test("posición acotada a la pista y tiempo legible", () => {
  assert.equal(safeMediaPosition(500, 200), 200)
  assert.equal(safeMediaPosition(-3, 200), 0)
  assert.equal(safeMediaPosition("x", 200), 0)
  assert.equal(formatMediaTime(65.9), "1:05")
  assert.equal(formatMediaTime(3725), "62:05")
  assert.equal(formatMediaTime(NaN), "0:00")
  assert.equal(formatMediaTime(-1), "0:00")
})
