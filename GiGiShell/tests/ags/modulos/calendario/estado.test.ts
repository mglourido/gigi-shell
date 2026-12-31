import { mock, test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular } from "../../servicios/energia/_falsos.ts"
import { archivoVacio } from "../../../../ags/modulos/calendario/persistencia/esquema.ts"
import { validarEvento } from "../../../../ags/modulos/calendario/dominio/validacion.ts"
import { evento } from "./dominio/_evento.ts"

process.env.TZ = "Europe/Madrid"
const local = (t: string) => new Date(t.replace(" ", "T") + ":00").getTime()
mock.timers.enable({ apis: ["Date"], now: local("2026-12-31 23:20") })

const [ticReloj, ponerTic] = createState(0)
let id = 0
simular({
  ags: { createState, createComputed: (fn: () => unknown) => ({ get: fn }) },
  "../../servicios/sistema/reloj.ts": { ticReloj },
  "./persistencia/repositorio.ts": {
    cargarCalendario: () => archivoVacio(), crearGuardadoCalendario: () => ({ programar: () => {}, guardarAhora: async () => true }), generarId: () => `ev-${++id}`,
  },
})
const estado = await import("../../../../ags/modulos/calendario/estado.ts")
const buscar = (i: string) => estado.eventos.get().find((e) => e.id === i)

test("el borrador nuevo es siempre válido, también a las 23 h", () => {
  for (const hora of ["00:00", "09:30", "22:30", "23:20"]) {
    mock.timers.setTime(local(`2026-12-31 ${hora}`))
    const borrador = { ...estado.borradorNuevo("2026-12-31"), titulo: "x" }
    assert.deepEqual(validarEvento(borrador), [], hora)
  }
})

test("«hoy» cambia a medianoche y pinchar un día de relleno cambia de mes", () => {
  mock.timers.setTime(local("2027-01-01 00:00"))
  ponerTic(1)
  assert.equal(estado.hoyReactivo.get(), "2027-01-01")
  estado.seleccionarFecha("2027-02-01")
  assert.deepEqual(estado.mesVisible.get(), { anio: 2027, mes: 2 })
  estado.irAHoy()
  assert.deepEqual([estado.mesVisible.get(), estado.fechaSeleccionada.get()], [{ anio: 2027, mes: 1 }, "2027-01-01"])
})

test("vaciar la ubicación, la descripción o el aviso al editar los quita de verdad", () => {
  const { id } = estado.crearEvento({
    ...estado.borradorNuevo("2027-01-05"), titulo: "  Cita ", ubicacion: "Sala 1", descripcion: "Notas",
  })
  assert.equal(buscar(id)!.titulo, "Cita")
  estado.abrirEdicion(buscar(id)!)
  const borrador = estado.edicion.get()!.borrador
  // Como el formulario: borra la clave de los textos vacíos y deja `aviso: undefined`.
  delete borrador.ubicacion
  delete borrador.descripcion
  borrador.aviso = undefined
  estado.actualizarEvento(id, borrador)
  assert.deepEqual([buscar(id)!.ubicacion, buscar(id)!.descripcion, buscar(id)!.aviso], [undefined, undefined, undefined])
})

test("editar el borrador no toca el evento hasta guardar", () => {
  const { id } = estado.crearEvento({ ...estado.borradorNuevo("2027-01-06"), titulo: "x" })
  estado.abrirEdicion(buscar(id)!)
  estado.edicion.get()!.borrador.inicio.fecha = "2030-01-01"
  assert.equal(buscar(id)!.inicio.fecha, "2027-01-06")
})

test("Google: borrar y editar quedan en cola; lo local se borra al momento", () => {
  estado.reemplazarEventos([
    evento("remoto", "2027-01-07", "2027-01-07", { origen: "google", remotoId: "r1" }),
    evento("sinsubir", "2027-01-07", "2027-01-07", { origen: "google", sincronizacion: { pendiente: "crear" } }),
    evento("local", "2027-01-07"),
  ])
  estado.actualizarEvento("sinsubir", { ...buscar("sinsubir")!, titulo: "y" })
  assert.equal(buscar("sinsubir")!.sincronizacion!.pendiente, "crear")
  estado.eliminarEvento("sinsubir")
  estado.eliminarEvento("local")
  estado.eliminarEvento("remoto")
  assert.deepEqual(estado.eventos.get().map((e) => e.id), ["remoto"])
  assert.equal(buscar("remoto")!.sincronizacion!.pendiente, "eliminar")
})

test("un formulario abierto antes de una sincronización no pisa lo de Google", () => {
  const base = { ...evento("g", "2027-03-01", "2027-03-01"), titulo: "cita", origen: "google", remotoId: "r", calendarioId: "a", sincronizacion: { etag: "v1" } } as any
  const delMovil = { ...base, titulo: "del móvil", sincronizacion: { etag: "v2" } }
  /** Abre el formulario sobre `base`, deja que pase `despues` y guarda lo tecleado. */
  const guardar = (despues: any[], titulo: string) => {
    estado.reemplazarEventos([base])
    estado.abrirEdicion(base)
    const { borrador, base: abierto } = estado.edicion.get()!
    borrador.titulo = titulo
    estado.reemplazarEventos(despues)
    return estado.actualizarEvento("g", borrador, abierto)
  }
  const resultado = () => estado.eventos.get().map((e) => [e.titulo, e.sincronizacion?.pendiente])

  let avisos = 0
  const soltar = estado.observarMutacionesLocales(() => avisos++)
  assert.equal(guardar([delMovil], "mío"), true)
  assert.equal(avisos, 1, "la copia pide subir")
  assert.deepEqual(resultado(), [["del móvil", undefined], ["mío (copia)", "crear"]])
  assert.equal(guardar([], "mío"), true, "borrado allí")
  assert.deepEqual(resultado(), [["mío (copia)", "crear"]])
  assert.equal(guardar([delMovil], "cita"), false, "no se tecleó nada")
  assert.equal(avisos, 2, "sin copia no hay nada que subir")
  soltar()
  assert.deepEqual(resultado(), [["del móvil", undefined]])
  assert.equal(guardar([delMovil], "del móvil"), false, "coincide")
  assert.deepEqual(resultado(), [["del móvil", undefined]])
  // Cambia solo la versión (la confirmación de una subida propia): es una edición normal.
  assert.equal(guardar([{ ...base, sincronizacion: { etag: "v2" } }], "mío"), false)
  assert.deepEqual(resultado(), [["mío", "editar"]])
})
