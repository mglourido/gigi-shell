import { test } from "node:test"
import assert from "node:assert/strict"
import {
  fusionar, mutacionesPendientes, trasSubir,
  resolverConflictoConLocal, resolverConflictoConRemoto,
} from "../../../../../ags/modulos/calendario/google/fusion.ts"

const google = (remotoId: string, extra: any = {}): any => ({
  id: `l-${remotoId}`, titulo: remotoId, origen: "google", calendarioId: "cal-a", remotoId,
  permiso: "escritura", todoElDia: true, color: "purple",
  inicio: { fecha: "2026-03-10" }, fin: { fecha: "2026-03-10" },
  sincronizacion: { etag: "v1" }, ...extra,
})
const local: any = { ...google("x"), id: "propio", origen: "local", calendarioId: "local", remotoId: undefined }
const otro = google("z", { calendarioId: "cal-b" })

const fundir = (locales: any[], extra: any = {}) =>
  fusionar(locales, { remotos: [], eliminados: [], calendarioId: "cal-a", completa: false, ...extra })

test("una respuesta vacía completa no toca lo local ni otros calendarios", () => {
  const r = fundir([local, otro, google("a")], { completa: true })
  assert.deepEqual(r.eventos, [local, otro])
  assert.equal(r.eliminados, 1)
})

test("incremental: lo ausente se conserva, lo cancelado se va, lo nuevo entra una sola vez", () => {
  const r = fundir([google("a"), google("b")], {
    eliminados: ["b"],
    remotos: [{ ...google("c"), id: "g-c" }],
  })
  assert.deepEqual(r.eventos.map((e) => e.remotoId), ["a", "c"])
})

test("la versión remota sustituye a la local conservando el id", () => {
  const r = fundir([google("a")], { remotos: [google("a", { id: "otro-id", titulo: "nuevo" })] })
  assert.equal(r.eventos.length, 1)
  assert.equal(r.eventos[0].id, "l-a")
  assert.equal(r.eventos[0].titulo, "nuevo")
})

test("un cambio local sin subir gana; solo es conflicto si el remoto cambió", () => {
  const pendiente = google("a", { titulo: "mío", sincronizacion: { etag: "v1", pendiente: "editar" } })
  const igual = fundir([pendiente], { remotos: [google("a")] })
  assert.equal(igual.eventos[0], pendiente)
  assert.equal(igual.conflictos, 0)
  const cambiado = fundir([pendiente], { remotos: [google("a", { sincronizacion: { etag: "v2" } })] })
  assert.equal(cambiado.eventos[0].titulo, "mío")
  assert.equal(cambiado.eventos[0].sincronizacion?.conflicto, true)
})

test("borrado remoto contra edición local conserva; contra borrado local elimina", () => {
  const editado = google("a", { sincronizacion: { etag: "v1", pendiente: "editar" } })
  const borrado = google("b", { sincronizacion: { etag: "v1", pendiente: "eliminar" } })
  const r = fundir([editado, borrado], { eliminados: ["a", "b"] })
  assert.deepEqual(r.eventos.map((e) => e.remotoId), ["a"])
  assert.equal(r.eventos[0].sincronizacion?.conflicto, true)
})

test("una pasada completa no borra lo que aún tiene cambios sin subir", () => {
  const editado = google("a", { sincronizacion: { pendiente: "editar" } })
  assert.deepEqual(fundir([editado], { completa: true }).eventos, [editado])
})

test("la cola excluye los conflictos, y resolverlos la recompone", () => {
  const lista = [google("a", { sincronizacion: { pendiente: "editar", conflicto: true } }), google("b")]
  assert.deepEqual(mutacionesPendientes(lista), [])
  assert.equal(mutacionesPendientes(resolverConflictoConLocal(lista, "l-a"))[0].tipo, "editar")
  assert.deepEqual(mutacionesPendientes(resolverConflictoConRemoto(lista, "l-a")), [])
})

test("trasSubir limpia el pendiente de lo que se subió tal cual, y quita lo borrado", () => {
  const enviado = google("a", { sincronizacion: { pendiente: "editar" } })
  const [subido] = trasSubir([enviado], "l-a", { etag: "v2" }, enviado)
  assert.deepEqual(subido.sincronizacion, { etag: "v2", actualizadoEn: undefined })
  assert.equal(subido.remotoId, "a")
  assert.deepEqual(trasSubir([enviado], "l-a", null, enviado), [])
})

test("trasSubir no da por subido lo que se editó o borró mientras la subida estaba en vuelo", () => {
  const enviado = google("a", { sincronizacion: { pendiente: "editar" } })
  const editado = { ...enviado, titulo: "segunda edición" }
  const borrado = { ...enviado, sincronizacion: { pendiente: "eliminar" } }
  for (const [ahora, tipo] of [[editado, "editar"], [borrado, "eliminar"]] as const) {
    const [ev] = trasSubir([ahora], "l-a", { etag: "v2" }, enviado)
    assert.equal(ev.titulo, ahora.titulo)
    assert.equal(ev.sincronizacion?.pendiente, tipo)
    assert.equal(ev.sincronizacion?.etag, "v2")
  }
})
