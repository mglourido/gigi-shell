import { test } from "node:test"
import assert from "node:assert/strict"
import { agendaDelDia, indicePorFecha, textoIntervalo } from "../../../../../ags/modulos/calendario/dominio/agenda.ts"
import { evento } from "./_evento.ts"

const viaje = evento("Viaje", "2026-12-30 09:00", "2027-01-02 18:00")

test("un evento de varios días sale en cada uno, con el texto que le toca, cruzando de año", () => {
  const texto = (f: string) => agendaDelDia([viaje], f).map(textoIntervalo)
  assert.deepEqual(texto("2026-12-29"), [])
  assert.deepEqual(texto("2026-12-30"), ["Desde 09:00"])
  assert.deepEqual(texto("2027-01-01"), ["Todo el día · continúa"])
  assert.deepEqual(texto("2027-01-02"), ["Hasta 18:00"])
  assert.deepEqual(texto("2027-01-03"), [])
})

test("orden: primero lo que ocupa el día entero, luego por hora y por título", () => {
  const lista = [
    evento("Zumba", "2027-01-01 08:00", "2027-01-01 09:00"),
    evento("Comida", "2027-01-01 14:00", "2027-01-01 15:00"),
    evento("Baile", "2027-01-01 08:00", "2027-01-01 09:00"),
    viaje,
    evento("Festivo", "2027-01-01"),
  ]
  assert.deepEqual(agendaDelDia(lista, "2027-01-01").map((i) => i.evento.id), ["Festivo", "Viaje", "Baile", "Zumba", "Comida"])
})

test("los puntos del mes se limitan al rango visible", () => {
  const indice = indicePorFecha([viaje], "2027-01-01", "2027-01-31")
  assert.deepEqual([...indice.keys()], ["2027-01-01", "2027-01-02"])
})

test("un fin anterior al inicio (JSON roto) no hace desaparecer el evento", () => {
  const roto = evento("Roto", "2027-01-05", "2027-01-01")
  assert.equal(agendaDelDia([roto], "2027-01-05").length, 1)
  assert.equal(agendaDelDia([roto], "2027-01-03").length, 0)
})

test("un evento borrado aquí y aún sin borrar en Google no se enseña", () => {
  const borrado = evento("Cita", "2027-01-05", "2027-01-05", { origen: "google", sincronizacion: { pendiente: "eliminar" } })
  const editado = evento("Otra", "2027-01-05", "2027-01-05", { origen: "google", sincronizacion: { pendiente: "editar" } })
  assert.deepEqual(agendaDelDia([borrado, editado], "2027-01-05").map((i) => i.evento.id), ["Otra"])
  assert.deepEqual(indicePorFecha([borrado, editado], "2027-01-01", "2027-01-31").get("2027-01-05")?.map((e) => e.id), ["Otra"])
})

test("uno borrado pero en conflicto sigue a la vista: nunca llegará a borrarse en Google", () => {
  const ev = evento("x", "2026-03-10", "2026-03-10", { sincronizacion: { pendiente: "eliminar", conflicto: true } })
  assert.equal(agendaDelDia([ev], "2026-03-10").length, 1)
})
