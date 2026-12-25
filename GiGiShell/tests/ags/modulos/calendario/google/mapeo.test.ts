// La zona se fija antes de tocar ninguna fecha: el mapeo trabaja en hora local.
process.env.TZ = "Europe/Madrid"

import { test } from "node:test"
import assert from "node:assert/strict"
import {
  desdeGoogle, haciaGoogle, desdeRFC3339, aRFC3339, calendarioDesdeGoogle, avisoDesdeRecordatorios,
} from "../../../../../ags/modulos/calendario/google/mapeo.ts"

const evento = (crudo: any, permiso: any = "escritura"): any => {
  const r = desdeGoogle({ id: "r1", ...crudo }, "cal-a", permiso)
  assert.equal(r.tipo, "evento")
  return (r as any).evento
}
const dia = (inicio: string, fin: string) => ({ start: { date: inicio }, end: { date: fin } })

test("el fin de día completo es exclusivo en Google e inclusivo aquí, ida y vuelta", () => {
  const e = evento(dia("2026-03-10", "2026-03-13"))
  assert.equal(e.fin.fecha, "2026-03-12")
  const cuerpo: any = haciaGoogle(e)
  assert.equal(cuerpo.start.date, "2026-03-10")
  assert.equal(cuerpo.end.date, "2026-03-13")
  assert.equal(evento(dia("2026-03-10", "2026-03-10")).fin.fecha, "2026-03-10")
})

test("las horas se convierten a la zona del equipo y suben con su desplazamiento", () => {
  assert.deepEqual(desdeRFC3339("2026-07-21T15:00:00-04:00"), { fecha: "2026-07-21", hora: "21:00" })
  assert.equal(desdeRFC3339("basura"), null)
  assert.equal(aRFC3339("2026-01-15", "09:00"), "2026-01-15T09:00:00+01:00")
  assert.equal(aRFC3339("2026-07-15", "09:00"), "2026-07-15T09:00:00+02:00")
  assert.equal(aRFC3339("2026-13-40", "09:00"), null)
})

test("cancelado es un borrado; sin id o sin fechas legibles se ignora", () => {
  assert.deepEqual(desdeGoogle({ id: "r1", status: "cancelled" }, "c", "lectura"), { tipo: "eliminado", remotoId: "r1" })
  for (const crudo of [{}, { id: "r1" }, { id: "r1", start: { date: "ayer" } }, { id: "r1", start: { dateTime: "x" } }]) {
    assert.equal(desdeGoogle(crudo, "c", "lectura").tipo, "ignorado")
  }
})

test("una instancia recurrente es de solo lectura y conserva el id local conocido", () => {
  assert.equal(evento({ ...dia("2026-03-10", "2026-03-11"), recurringEventId: "serie" }).permiso, "lectura")
  const r: any = desdeGoogle({ id: "r1", ...dia("2026-03-10", "2026-03-11") }, "cal-a", "escritura", () => "ev-1")
  assert.equal(r.evento.id, "ev-1")
  assert.equal(r.evento.titulo, "(sin título)")
})

test("recordatorios: el popup más temprano, los del calendario con useDefault, y siempre se suben", () => {
  assert.equal(avisoDesdeRecordatorios([{ method: "email", minutes: 999 }, { method: "popup", minutes: 10 }, { method: "popup", minutes: 60 }]), 60)
  assert.equal(avisoDesdeRecordatorios("roto"), undefined)
  const r: any = desdeGoogle({ id: "r1", ...dia("2026-03-10", "2026-03-11"), reminders: { useDefault: true } }, "c", "lectura", undefined, 30)
  assert.equal(r.evento.aviso, 30)
  assert.deepEqual((haciaGoogle(evento(dia("2026-03-10", "2026-03-11"))) as any).reminders, { useDefault: false, overrides: [] })
})

test("vaciar descripción o ubicación las borra en Google (la subida es un PATCH)", () => {
  const cuerpo: any = haciaGoogle(evento(dia("2026-03-10", "2026-03-11")))
  assert.equal(cuerpo.description, "")
  assert.equal(cuerpo.location, "")
  const lleno: any = haciaGoogle(evento({ ...dia("2026-03-10", "2026-03-11"), description: "d", location: "l" }))
  assert.deepEqual([lleno.description, lleno.location], ["d", "l"])
})

test("cambiar entre día completo y con hora anula el campo anterior en el PATCH", () => {
  const completo: any = haciaGoogle(evento(dia("2026-03-10", "2026-03-11")))
  assert.equal(completo.start.dateTime, null)
  assert.equal(completo.end.dateTime, null)
  const conHora: any = haciaGoogle(evento({ start: { dateTime: "2026-03-10T09:00:00+01:00" }, end: { dateTime: "2026-03-10T10:00:00+01:00" } }))
  assert.equal(conHora.start.date, null)
  assert.equal(conHora.end.date, null)
  assert.equal(conHora.start.dateTime, "2026-03-10T09:00:00+01:00")
})

test("solo owner y writer escriben; una entrada sin id se descarta", () => {
  for (const [rol, permiso] of [["owner", "escritura"], ["writer", "escritura"], ["reader", "lectura"], [undefined, "lectura"]]) {
    assert.equal(calendarioDesdeGoogle({ id: "c", accessRole: rol })?.permiso, permiso)
  }
  assert.equal(calendarioDesdeGoogle({ accessRole: "owner" }), null)
  assert.equal(calendarioDesdeGoogle(null), null)
})

test("al CREAR (sin id remoto) no se manda ningún null: no hay formato anterior que anular", () => {
  for (const e of [dia("2026-03-10", "2026-03-11"), { start: { dateTime: "2026-03-10T09:00:00+01:00" }, end: { dateTime: "2026-03-10T10:00:00+01:00" } }]) {
    const cuerpo: any = haciaGoogle({ ...evento(e), remotoId: undefined })
    assert.equal(Object.values(cuerpo.start).includes(null) || Object.values(cuerpo.end).includes(null), false)
  }
})
