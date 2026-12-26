import { test } from "node:test"
import assert from "node:assert/strict"
import { leerArchivo, escribirArchivo } from "../../../../../ags/modulos/calendario/persistencia/esquema.ts"

const evento = (extra: any = {}): any => ({
  id: "e1", titulo: "Cita", todoElDia: false, color: "teal", origen: "local", calendarioId: "local",
  permiso: "escritura", inicio: { fecha: "2026-03-10", hora: "09:00" }, fin: { fecha: "2026-03-10", hora: "10:00" },
  ...extra,
})
const leer = (...eventos: any[]) => leerArchivo({ version: 1, eventos })

test("escribir y releer no pierde nada, incluida la cola de subida", () => {
  const completo = evento({
    origen: "google", calendarioId: "cal-a", remotoId: "r1", descripcion: "d", ubicacion: "u", aviso: 0,
    sincronizacion: { etag: "v1", actualizadoEn: "2026-03-01T00:00:00Z", pendiente: "eliminar" },
  })
  const archivo = { version: 1, eventos: [completo], configuracion: { calendariosVisibles: ["cal-a"] } }
  const releido = leerArchivo(JSON.parse(JSON.stringify(escribirArchivo(archivo))))
  assert.deepEqual(releido.archivo, archivo)
  assert.deepEqual(releido.problemas, [])
})

test("un evento ilegible o repetido cae solo, y se informa", () => {
  const r = leer(evento(), null, "texto", { id: "sin-titulo" }, evento({ id: "mala", inicio: { fecha: "x" }, fin: null }), evento())
  assert.deepEqual(r.archivo.eventos.map((e) => e.id), ["e1"])
  assert.equal(r.problemas.length, 1)
})

test("una hora rota degrada a día completo en vez de perder el evento", () => {
  const [e] = leer(evento({ inicio: { fecha: "2026-03-10", hora: "9h" } })).archivo.eventos
  assert.equal(e.todoElDia, true)
  assert.equal(e.inicio.fecha, "2026-03-10")
  const [f] = leer(evento({ fin: { fecha: "2026-03-10", hora: "25:99" } })).archivo.eventos
  assert.deepEqual([f.todoElDia, f.fin.fecha, f.fin.hora], [true, "2026-03-10", undefined])
})

test("contenido que no es un calendario, o de otra versión, se señala sin lanzar", () => {
  for (const datos of [null, 7, "x", [evento()], { eventos: {} }, { version: 99, eventos: [] }]) {
    assert.ok(leerArchivo(datos).problemas.length > 0, JSON.stringify(datos))
  }
  assert.deepEqual(leerArchivo({}).problemas, [])
})
