import { test } from "node:test"
import assert from "node:assert/strict"
import * as p from "../../../../../ags/modulos/calendario/reloj/planificadorAlarmas.ts"
import type { Alarma, DiaSemana } from "../../../../../ags/modulos/calendario/reloj/tipos.ts"

process.env.TZ = "Europe/Madrid"
const local = (t: string) => new Date(t.replace(" ", "T") + ":00").getTime()
const hora = (ms: number | null) => (ms === null ? null : new Date(ms).toLocaleString("sv-SE").slice(0, 16))

const TODOS: DiaSemana[] = [0, 1, 2, 3, 4, 5, 6]
const semanal = (h: string, dias = TODOS, id = h): Alarma => ({ id, etiqueta: "", hora: h, activa: true, tipo: "semanal", dias })
const puntual = (fecha: string, h: string, id = fecha): Alarma => ({ id, etiqueta: "", hora: h, activa: true, tipo: "puntual", fecha })
const proxima = (a: Alarma, desde: string) => hora(p.proximaActivacion(a, local(desde)))

test("semanal: hoy si no ha pasado, y si no el siguiente día marcado, cruzando de año", () => {
  // 2026-12-31 es jueves (3).
  assert.equal(proxima(semanal("07:00", [3]), "2026-12-31 06:59"), "2026-12-31 07:00")
  assert.equal(proxima(semanal("07:00", [3]), "2026-12-31 07:00"), "2027-01-07 07:00")
  assert.equal(proxima(semanal("07:00", [4]), "2026-12-31 07:00"), "2027-01-01 07:00")
  assert.equal(proxima(semanal("07:00", []), "2026-12-31 07:00"), null)
})

test("no suena lo desactivado, lo pasado ni lo ilegible", () => {
  assert.equal(proxima({ ...semanal("07:00"), activa: false }, "2027-01-01 00:00"), null)
  assert.equal(proxima(puntual("2027-01-01", "07:00"), "2027-01-01 07:00"), null)
  assert.equal(proxima(puntual("2027-02-29", "07:00"), "2027-01-01 00:00"), null)
  assert.equal(proxima(semanal("25:00"), "2027-01-01 00:00"), null)
})

test("cambio de hora: sigue siendo hora de pared, y ni se salta ni se repite", () => {
  assert.equal(proxima(semanal("07:00"), "2026-03-28 08:00"), "2026-03-29 07:00")
  assert.equal(proxima(semanal("07:00"), "2026-10-24 08:00"), "2026-10-25 07:00")
  // Las 02:30 no existen el día que se adelanta: suena a las 03:30.
  assert.equal(proxima(semanal("02:30"), "2026-03-29 00:00"), "2026-03-29 03:30")
  // El día que se atrasa hay dos 02:30: suena solo en la primera.
  const primera = p.proximaActivacion(semanal("02:30"), local("2026-10-25 00:00"))!
  assert.equal(hora(p.proximaActivacion(semanal("02:30"), primera)), "2026-10-26 02:30")
})

test("revisión: (desde, hasta], las simultáneas suenan todas y lo muy atrasado se pierde", () => {
  const lista = [semanal("07:00", TODOS, "a"), puntual("2027-01-01", "07:00", "b")]
  const t = local("2027-01-01 07:00")
  const ids = (r: Alarma[]) => r.map((a) => a.id)
  assert.deepEqual(ids(p.revisarAlarmas(lista, t - 60_000, t).suenan.map(({ alarma }) => alarma)), ["a", "b"])
  assert.deepEqual(ids(p.revisarAlarmas(lista, t, t + 60_000).suenan.map(({ alarma }) => alarma)), [])
  assert.deepEqual(ids(p.revisarAlarmas(lista, t - 60_000, t + p.TOLERANCIA_ALARMA_MS).suenan.map(({ alarma }) => alarma)), ["a", "b"])
  const tarde = p.revisarAlarmas(lista, t - 60_000, t + 3_600_000)
  assert.deepEqual([ids(tarde.suenan.map(({ alarma }) => alarma)), ids(tarde.perdidas)], [[], ["a", "b"]])
})

test("tras días suspendido, la de hoy que aún está a tiempo suena", () => {
  const r = p.revisarAlarmas([semanal("07:00")], local("2027-01-01 23:00"), local("2027-01-04 07:00") + 20_000)
  assert.equal(r.suenan.length, 1)
  assert.equal(r.perdidas.length, 0)
})

test("tras sonar, la puntual se apaga y la semanal sigue", () => {
  assert.equal(p.trasSonar(puntual("2027-01-01", "07:00")).activa, false)
  assert.equal(p.trasSonar(semanal("07:00")).activa, true)
})

test("al cargar solo se apagan las puntuales vencidas, sin borrarlas", () => {
  const r = p.sanearAlCargar(
    [puntual("2026-12-01", "07:00", "vieja"), puntual("2027-06-01", "07:00", "futura"), semanal("07:00", TODOS, "s")],
    local("2027-01-01 00:00"),
  )
  assert.deepEqual(r.desactivadas, ["vieja"])
  assert.deepEqual(r.alarmas.map((a) => a.activa), [false, true, true])
})

test("siguiente vencimiento e indicador de la barra: la más próxima primero, ventana de 1 h", () => {
  const lista = [semanal("07:50"), semanal("07:10"), semanal("09:00")]
  const ahora = local("2027-01-01 07:00")
  assert.equal(p.siguienteVencimiento(lista, ahora)!.alarma.hora, "07:10")
  assert.equal(p.siguienteVencimiento([], ahora), null)
  const aviso = p.avisoAlarmas(lista, ahora)
  assert.deepEqual(aviso.proximas.map((v) => p.lineaAvisoAlarma(v, ahora)), ["07:10 · en 10 min", "07:50 · en 50 min"])
  assert.equal(aviso.inminente, true)
  assert.equal(p.avisoAlarmas(lista, local("2027-01-01 06:54")).inminente, false)
})

test("«en cuánto»: «Mañana» es mañana de calendario, no entre 24 y 48 horas", () => {
  const en = (a: Alarma, desde: string) => p.textoProximaActivacion(a, local(desde))
  // 2027-01-04 es lunes.
  assert.equal(en(semanal("07:00"), "2027-01-04 06:15"), "En 45 min")
  assert.equal(en(semanal("07:00"), "2027-01-04 08:00"), "En 23 h")
  assert.equal(en(puntual("2027-01-05", "09:00"), "2027-01-04 08:00"), "Mañana")
  assert.equal(en(semanal("07:00", [2]), "2027-01-04 08:00"), "En 2 días")
  assert.equal(en(semanal("07:00", [3]), "2027-01-04 23:00"), "En 3 días")
  // Día de 25 horas: más de 24 h por delante y todavía es hoy.
  assert.equal(en(puntual("2026-10-25", "23:45"), "2026-10-25 00:10"), "En 24 h 35 min")
})

test("chip de repetición", () => {
  const chip = (dias: DiaSemana[]) => p.textoRepeticion(semanal("07:00", dias))
  assert.equal(p.textoRepeticion(puntual("2027-01-01", "07:00")), "Una vez")
  assert.equal(chip(TODOS), "Todos los días")
  assert.equal(chip([4, 0, 1, 2, 3]), "Entre semana")
  assert.equal(chip([6, 5]), "Fin de semana")
  assert.equal(chip([2, 0]), "L X")
  assert.equal(chip([]), "Sin días")
})
