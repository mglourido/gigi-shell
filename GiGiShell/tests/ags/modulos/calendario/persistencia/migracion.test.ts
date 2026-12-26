import { test } from "node:test"
import assert from "node:assert/strict"
import { migrarArchivoAntiguo } from "../../../../../ags/modulos/calendario/persistencia/migracion.ts"
import { leerArchivo } from "../../../../../ags/modulos/calendario/persistencia/esquema.ts"
import { validarEvento } from "../../../../../ags/modulos/calendario/dominio/validacion.ts"

let n = 0
const migrar = (datos: unknown) => migrarArchivoAntiguo(datos, () => `nuevo-${++n}`)
const viejo = (extra: any) => ({ id: "v1", title: "Cita", date: "2026-03-10", color: "red", allDay: false, ...extra })

test("horas incompletas o imposibles dan un evento que el formulario acepta", () => {
  const casos: [any, boolean, string?, string?][] = [
    [{ startTime: "09:00", endTime: "11:00" }, false, "09:00", "11:00"],
    [{ startTime: "09:00" }, false, "09:00", "10:00"],
    [{ startTime: "09:00", endTime: "08:00" }, false, "09:00", "10:00"],
    [{ startTime: "23:30" }, false, "23:30", "23:59"],
    [{ startTime: "23:59" }, true],
    [{}, true],
  ]
  for (const [extra, todoElDia, desde, hasta] of casos) {
    const [e] = migrar([viejo(extra)]).archivo.eventos
    assert.deepEqual([e.todoElDia, e.inicio.hora, e.fin.hora], [todoElDia, desde, hasta], JSON.stringify(extra))
    assert.deepEqual(validarEvento(e), [])
  }
})

test("ids repetidos o ausentes no se pisan, y lo sin fecha se cuenta aparte", () => {
  const r = migrar([viejo({}), viejo({}), viejo({ id: undefined }), viejo({ date: "mañana" }), null])
  assert.equal(r.migrados, 3)
  assert.equal(r.descartados, 2)
  assert.equal(new Set(r.archivo.eventos.map((e) => e.id)).size, 3)
})

test("lo migrado se relee entero con el lector nuevo", () => {
  const { archivo } = migrar([viejo({ startTime: "09:00" }), viejo({ id: "v2", title: "" })])
  const releido = leerArchivo(JSON.parse(JSON.stringify(archivo)))
  assert.deepEqual(releido.problemas, [])
  assert.deepEqual(releido.archivo, archivo)
  assert.equal(migrar({ no: "es una lista" }).migrados, 0)
})

test("la migración conserva id, título y color; solo rellena lo que falta", () => {
  const [bien] = migrar([viejo({})]).archivo.eventos
  assert.deepEqual([bien.id, bien.titulo, bien.color], ["v1", "Cita", "red"])
  const [mal] = migrar([viejo({ id: "", title: "   ", color: "fucsia" })]).archivo.eventos
  assert.match(mal.id, /^nuevo-/)
  assert.equal(mal.titulo, "(sin título)")
  assert.notEqual(mal.color, "fucsia")
})
