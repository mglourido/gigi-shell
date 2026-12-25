import { test } from "node:test"
import assert from "node:assert/strict"
import {
  construirCuadriculaMes, desdeFechaISO, desplazarMes, diferenciaEnDias, horaAMinutos,
  minutosAHora, rangoFechas, sumarDias,
} from "../../../../../ags/modulos/calendario/dominio/fechas.ts"

// Una zona con cambio de hora: la aritmética de días no puede depender de ella.
process.env.TZ = "Europe/Madrid"

test("fechas: solo se aceptan días que existen (bisiestos incluidos)", () => {
  for (const f of ["2028-02-29", "2000-02-29", "2026-12-31"]) assert.ok(desdeFechaISO(f), f)
  for (const f of ["2026-02-29", "2100-02-29", "2026-04-31", "2026-13-01", "2026-00-10", "2026-1-5", "", "hoy"]) {
    assert.equal(desdeFechaISO(f), null, f)
  }
})

test("sumar días cruza mes, año, febrero y los cambios de hora sin saltarse ninguno", () => {
  assert.equal(sumarDias("2026-12-31", 1), "2027-01-01")
  assert.equal(sumarDias("2028-02-28", 1), "2028-02-29")
  assert.equal(sumarDias("2026-03-01", -1), "2026-02-28")
  assert.equal(sumarDias("2026-03-28", 2), "2026-03-30")
  assert.equal(sumarDias("2026-10-24", 2), "2026-10-26")
  assert.equal(diferenciaEnDias("2026-03-28", "2026-03-30"), 2)
  assert.equal(sumarDias("roto", 3), "roto")
  assert.deepEqual(rangoFechas("2026-10-24", "2026-10-26"), ["2026-10-24", "2026-10-25", "2026-10-26"])
  assert.deepEqual(rangoFechas("2026-10-26", "2026-10-24"), [])
})

test("cuadrícula: 42 días seguidos, de lunes a domingo, con todo el mes dentro", () => {
  for (const [anio, mes, dias] of [[2026, 2, 28], [2028, 2, 29], [2026, 3, 31], [2026, 12, 31], [2027, 1, 31]]) {
    const celdas = construirCuadriculaMes(anio, mes)
    assert.equal(celdas.length, 42)
    assert.equal(new Date(`${celdas[0].fecha}T12:00:00Z`).getUTCDay(), 1, "empieza en lunes")
    celdas.forEach((c, i) => assert.equal(c.fecha, sumarDias(celdas[0].fecha, i)))
    assert.equal(celdas.filter((c) => c.delMes).length, dias, `${anio}-${mes}`)
  }
})

test("desplazar de mes cambia de año en los dos sentidos", () => {
  assert.deepEqual(desplazarMes(2026, 12, 1), { anio: 2027, mes: 1 })
  assert.deepEqual(desplazarMes(2026, 1, -1), { anio: 2025, mes: 12 })
  assert.deepEqual(desplazarMes(2026, 5, -17), { anio: 2024, mes: 12 })
})

test("horas: ida y vuelta, rechazo de basura y recorte al día", () => {
  assert.equal(horaAMinutos("09:30"), 570)
  assert.equal(minutosAHora(570), "09:30")
  for (const h of ["24:00", "09:60", "9:30", "", "09:30:00"]) assert.equal(horaAMinutos(h), -1, h)
  assert.equal(minutosAHora(1440), "23:59")
  assert.equal(minutosAHora(-5), "00:00")
})
