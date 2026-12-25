import { test } from "node:test"
import assert from "node:assert/strict"
import {
  OPCIONES_AVISO_DIA_COMPLETO, avisosQueVencen, instanteAviso, instanteFin, opcionesAviso, sanearAviso,
  siguienteAviso, textoAviso,
} from "../../../../../ags/modulos/calendario/dominio/avisos.ts"
import { evento } from "./_evento.ts"

process.env.TZ = "Europe/Madrid"
/** Hora local de pared. */
const local = (t: string) => new Date(t.replace(" ", "T") + ":00").getTime()
const hora = (ms: number | null) => new Date(ms!).toLocaleString("sv-SE").slice(0, 16)

test("día completo: «a las 9:00» son las 9:00 aunque haya cambio de hora por medio", () => {
  // 2026: se adelanta el 29 de marzo y se atrasa el 25 de octubre.
  for (const [dia, aviso, esperado] of [
    ["2026-03-30", 2340, "2026-03-28 09:00"],
    ["2026-04-02", 9540, "2026-03-26 09:00"],
    ["2026-10-26", 2340, "2026-10-24 09:00"],
    ["2026-10-26", 900, "2026-10-25 09:00"],
    ["2027-01-01", 360, "2026-12-31 18:00"],
  ] as const) {
    assert.equal(hora(instanteAviso(evento("x", dia, dia, { aviso }))), esperado, `${dia} ${aviso}`)
  }
})

test("con hora: los minutos se restan de verdad, también a través del cambio de hora", () => {
  const ev = evento("x", "2026-03-29 03:00", "2026-03-29 04:00", { aviso: 60 })
  assert.equal(instanteAviso(ev), local("2026-03-29 03:00") - 3_600_000)
})

test("día completo: acaba al empezar el día siguiente al último", () => {
  assert.equal(hora(instanteFin(evento("x", "2026-12-31"))), "2027-01-01 00:00")
})

test("cada aviso sale una sola vez, y atrasado solo si el evento sigue en curso", () => {
  const ev = evento("x", "2027-01-05 18:00", "2027-01-05 19:00", { aviso: 10 })
  const t = local("2027-01-05 17:50")
  assert.deepEqual(avisosQueVencen([ev], t - 60_000, t), [ev])
  assert.deepEqual(avisosQueVencen([ev], t, t + 60_000), [])
  assert.deepEqual(avisosQueVencen([ev], t - 3_600_000, local("2027-01-05 18:30")), [ev])
  assert.deepEqual(avisosQueVencen([ev], t - 3_600_000, local("2027-01-05 19:00")), [])
})

test("un evento sin duración (Google los permite) avisa igual al empezar", () => {
  const ev = evento("x", "2027-01-05 18:00", "2027-01-05 18:00", { aviso: 0 })
  const t = local("2027-01-05 18:00")
  assert.deepEqual(avisosQueVencen([ev], t - 60_000, t + 40), [ev])
  assert.deepEqual(avisosQueVencen([ev], t - 60_000, t + 3_600_000), [])
})

test("sin aviso o pendiente de borrar no avisa; el siguiente es el más próximo futuro", () => {
  const a = evento("a", "2027-01-05 18:00", "2027-01-05 19:00", { aviso: 10 })
  const b = evento("b", "2027-01-05 12:00", "2027-01-05 13:00", { aviso: 0 })
  const mudo = evento("c", "2027-01-05 09:00", "2027-01-05 10:00")
  const borrado = evento("d", "2027-01-05 08:00", "2027-01-05 09:00", { aviso: 0, sincronizacion: { pendiente: "eliminar" } })
  const lista = [a, b, mudo, borrado]
  assert.equal(siguienteAviso(lista, local("2027-01-05 07:00")), local("2027-01-05 12:00"))
  assert.equal(siguienteAviso(lista, local("2027-01-05 12:00")), local("2027-01-05 17:50"))
  assert.equal(siguienteAviso(lista, local("2027-01-05 18:00")), null)
})

test("aviso leído de fuera: entero entre 0 y cuatro semanas, o nada", () => {
  assert.equal(sanearAviso(0), 0)
  assert.equal(sanearAviso(9.6), 10)
  assert.equal(sanearAviso(40_320), 40_320)
  for (const v of [-1, 40_321, NaN, Infinity, "10", null, undefined, {}]) assert.equal(sanearAviso(v), undefined, String(v))
})

test("un aviso de Google fuera de la lista se conserva como opción propia", () => {
  const extra = opcionesAviso(false, 90).at(-1)!
  assert.deepEqual(extra, { minutos: 90, etiqueta: "1 h 30 min antes" })
  assert.equal(opcionesAviso(true, 1440 * 2 + 60).at(-1)!.etiqueta, "3 días antes a las 23:00")
  assert.equal(opcionesAviso(true, 900).length, OPCIONES_AVISO_DIA_COMPLETO.length)
})

test("texto de la notificación según cuánto falta", () => {
  const ev = evento("x", "2027-01-05 18:00", "2027-01-05 19:00", { ubicacion: "Sala 1" })
  assert.equal(textoAviso(ev, local("2027-01-05 17:50")), "Empieza en 10 min (18:00) · Sala 1")
  assert.equal(textoAviso(ev, local("2027-01-05 18:00")), "Empieza ahora (18:00) · Sala 1")
  assert.equal(textoAviso(ev, local("2027-01-05 18:20")), "Empezó a las 18:00 · Sala 1")
  // Domingo de 23 horas: sigue siendo «mañana».
  assert.equal(textoAviso(evento("y", "2026-03-30"), local("2026-03-29 09:00")), "Mañana, todo el día")
})

test("día completo con los minutos sueltos de Google (10, 30, 90): no se adelanta una hora", () => {
  for (const [aviso, esperado] of [[10, "2026-03-09 23:50"], [30, "2026-03-09 23:30"], [90, "2026-03-09 22:30"]] as const) {
    assert.equal(hora(instanteAviso(evento("x", "2026-03-10", "2026-03-10", { aviso }))), esperado, String(aviso))
  }
})
