// Las reglas horarias deciden qué se le escribe al hardware y cuándo. Lo que más fácil se rompe:
// el cruce de medianoche, los empates entre franjas encadenadas y lo que venga del JSON.
import { test } from "node:test"
import assert from "node:assert/strict"
import {
  activeRuleFor, activeSetpoint, dentroDeFranja, normalizeRules, parseHM, ruleKey, sanearBrillo,
  sanearTemperatura, ultimoDisparo, type NightRule,
} from "../../../../ags/servicios/pantalla/schedule.ts"

const a = (h: number, m = 0) => ({ h, m })
const franja = (start: string, end: string | null, temp: number | null, brightness: number | null = null): NightRule =>
  ({ start, end, temp, brightness })

test("una franja que cruza medianoche dispara inicio y fin a sus horas", () => {
  const reglas = [franja("22:00", "07:00", 3500)]
  for (const [hora, tipo, hace] of [
    [a(22), "inicio", 0], [a(23, 59), "inicio", 119], [a(0), "inicio", 120],
    [a(6, 59), "inicio", 539], [a(7), "fin", 0], [a(21, 59), "fin", 899],
  ] as const) {
    const d = ultimoDisparo(hora, reglas, "temp")!
    assert.deepEqual([d.tipo, d.hace], [tipo, hace], `a las ${hora.h}:${hora.m}`)
  }
})

test("dentroDeFranja incluye el inicio, excluye el fin y cruza medianoche", () => {
  const noche = franja("22:00", "07:00", 3500)
  assert.deepEqual([a(21, 59), a(22), a(0), a(6, 59), a(7)].map((h) => dentroDeFranja(h, noche)),
    [false, true, true, true, false])
  assert.equal(dentroDeFranja(a(23), franja("22:00", null, 3500)), false)
  assert.equal(dentroDeFranja(a(22), franja("22:00", "22:00", 3500)), false)
})

test("en franjas encadenadas el inicio gana al fin del mismo minuto, en cualquier orden", () => {
  const dia = franja("07:00", "22:00", 6000), noche = franja("22:00", "07:00", 3500)
  for (const reglas of [[dia, noche], [noche, dia]]) {
    assert.equal(activeRuleFor(a(22), reglas, "temp"), noche)
    assert.equal(activeRuleFor(a(7), reglas, "temp"), dia)
  }
})

test("cada canal solo mira las reglas que lo programan; 0 es «apagar», no «no tocar»", () => {
  const reglas = [franja("08:00", null, null, 80), franja("20:00", null, 0), franja("21:00", null, 3000)]
  assert.equal(activeSetpoint(a(20, 30), reglas, "temp"), 0)
  assert.equal(activeSetpoint(a(23), reglas, "brightness"), 80)
  assert.equal(activeSetpoint(a(12), [franja("22:00", "07:00", 3500)], "temp"), null)
  assert.equal(ultimoDisparo(a(12), reglas.slice(1), "brightness"), null)
  assert.equal(ultimoDisparo(a(12), [franja("10:00", "10:00", 3000)], "temp"), null)
})

test("el saneado acota valores y distingue 0, vacío y basura", () => {
  assert.deepEqual([0, 500, 3500.4, 99999, "4000", null, "", "x", NaN].map(sanearTemperatura),
    [0, 1000, 3500, 6500, 4000, null, null, null, null])
  assert.deepEqual([0, 55.6, 400, -3, null, "y"].map(sanearBrillo), [1, 56, 100, 1, null, null])
})

test("lo que no es una lista de reglas no rompe ni dispara", () => {
  for (const basura of [null, undefined, 3, "x", {}, [null, 4, "a", {}]]) {
    assert.deepEqual(normalizeRules(basura), [])
  }
  assert.deepEqual(normalizeRules([{ start: "7:05", end: "mal", temp: "3000", brightness: 500 }]),
    [{ start: "07:05", end: null, temp: 3000, brightness: 100 }])
})

test("una hora fuera del día no entra: dispararía cada minuto pasada la medianoche", () => {
  assert.deepEqual(normalizeRules([{ start: "25:00", end: null, temp: 3000 }, { start: "10:75", temp: 3000 }]), [])
  const [sinFin] = normalizeRules([{ start: "22:00", end: "99:00", temp: 3000 }])
  assert.equal(sinFin.end, null)
  // «24:00» sigue valiendo como medianoche.
  assert.equal(normalizeRules([{ start: "22:00", end: "24:00", temp: 3000 }])[0].end, "24:00")
})

test("el formato viejo de puntos de cambio se migra a franjas y los terminadores desaparecen", () => {
  const migradas = normalizeRules([{ time: "07:00", temp: 0 }, { time: "22:00", temp: 3500 }])
  assert.deepEqual(migradas, [{ start: "22:00", end: "07:00", temp: 3500, brightness: null }])
  assert.deepEqual(normalizeRules([{ time: "22:00", temp: 3500 }]), [], "un punto único no tiene final")
  assert.deepEqual(normalizeRules(migradas), migradas, "normalizar dos veces no cambia nada")
})

test("la clave de una regla distingue franja de regla abierta", () => {
  assert.notEqual(ruleKey(franja("22:00", null, 3000)), ruleKey(franja("22:00", "07:00", 3000)))
})

test("la hora escrita se pasa a minutos; lo que no es una hora vale medianoche", () => {
  assert.deepEqual(["00:00", "7:05", "23:59"].map(parseHM), [0, 425, 1439])
  assert.deepEqual(["", "7", "7:5", "aa:bb", " 07:00"].map(parseHM), [0, 0, 0, 0, 0])
})
