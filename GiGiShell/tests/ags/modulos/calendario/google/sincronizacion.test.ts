// La orquestación entera (cola de subida, cliente HTTP, mapeo y fusión reales) con un `curl`, un
// estado y un disco de mentira: no sale ninguna petición ni se toca $HOME.
import { test, beforeEach } from "node:test"
import assert from "node:assert/strict"
import { simular, createState, GLib, execAsync, sistema } from "../../../servicios/energia/_falsos.ts"

const [eventos, establecer] = createState<any[]>([])
const disco = new Map<string, any>()
const [calendarVisible] = createState(false)

simular({
  "gi://GLib": { default: GLib },
  "ags": { createState },
  "ags/process": { execAsync },
  "../../../estado/shell": { calendarVisible },
  "../estado.ts": { eventos, reemplazarEventos: establecer },
  "../persistencia/repositorio.ts": { RUTA_SYNC: "sync" },
  "./autenticacion.ts": {
    hayCuentaConfigurada: () => true,
    obtenerAccessToken: async () => "token-falso",
    invalidarToken: () => {},
  },
  "../../../servicios/almacenamiento/json.ts": {
    cargarJsonCrudo: (ruta: string) => disco.get(ruta) ?? null,
    saveJsonAsync: (ruta: string, datos: unknown) => void disco.set(ruta, structuredClone(datos)),
  },
})
const { sincronizar, estadoSync } = await import("../../../../../ags/modulos/calendario/google/sincronizacion.ts")

interface Peticion { metodo: string; ruta: string; q: URLSearchParams }
const peticiones: Peticion[] = []
/** Cada test decide qué contesta Google: `[estado, cuerpo]`. */
let google: (p: Peticion) => [number, unknown]
sistema.responder = (argv) => {
  const url = new URL(argv.at(-1)!)
  const p = { metodo: argv[argv.indexOf("-X") + 1], ruta: url.pathname.replace("/calendar/v3", ""), q: url.searchParams }
  peticiones.push(p)
  const [estado, cuerpo] = google(p)
  if (estado === 0) throw new Error("sin red")
  return `${cuerpo === null ? "" : JSON.stringify(cuerpo)}\n${estado}`
}

const CALENDARIOS: [number, unknown] = [200, { items: [{ id: "a", accessRole: "owner" }] }]
const remoto = (id: string, titulo = id, etag = "v1") =>
  ({ id, etag, summary: titulo, start: { date: "2026-03-10" }, end: { date: "2026-03-11" } })
const local = (id: string, extra: any = {}): any => ({
  id: `l-${id}`, remotoId: id, titulo: id, origen: "google", calendarioId: "a", permiso: "escritura",
  todoElDia: true, color: "purple", inicio: { fecha: "2026-03-10" }, fin: { fecha: "2026-03-10" },
  sincronizacion: { etag: "v1" }, ...extra,
})
const pendiente = (id: string, tipo: string) => local(id, { sincronizacion: { etag: "v1", pendiente: tipo } })
const titulos = () => eventos.get().map((e) => e.titulo)

beforeEach(() => {
  establecer([])
  disco.clear()
  peticiones.length = 0
})

test("sin red no se toca nada", async () => {
  const antes = [local("x"), pendiente("y", "editar")]
  establecer(antes)
  google = () => [0, null]
  await sincronizar({ manual: true })
  assert.equal(eventos.get(), antes)
  assert.equal(estadoSync.get().fase, "sin-conexion")
})

test("primera pasada: recorre las páginas y guarda el syncToken de la última", async () => {
  google = ({ ruta, q }) => ruta === "/users/me/calendarList" ? CALENDARIOS
    : q.get("pageToken") ? [200, { items: [remoto("dos")], nextSyncToken: "s1" }]
    : [200, { items: [remoto("uno")], nextPageToken: "p2" }]
  await sincronizar({ manual: true })
  assert.deepEqual(titulos(), ["uno", "dos"])
  assert.deepEqual(disco.get("sync"), { a: "s1" })
  assert.equal(estadoSync.get().fase, "actualizado")
})

test("410: rehace la pasada completa sin token, sin duplicar ni perder lo local", async () => {
  disco.set("sync", { a: "viejo" })
  const propio = local("p", { origen: "local", calendarioId: "local", remotoId: undefined })
  establecer([propio, local("sigue"), local("fantasma")])
  google = ({ ruta, q }) => ruta === "/users/me/calendarList" ? CALENDARIOS
    : q.get("syncToken") ? [410, { error: {} }]
    : [200, { items: [remoto("sigue")], nextSyncToken: "s2" }]
  await sincronizar({ manual: true })
  assert.deepEqual(eventos.get().map((e) => e.id), ["l-p", "l-sigue"])
  assert.deepEqual(disco.get("sync"), { a: "s2" })
})

test("si falla una página, ese calendario queda como estaba", async () => {
  const antes = [local("x")]
  establecer(antes)
  google = ({ ruta, q }) => ruta === "/users/me/calendarList" ? CALENDARIOS
    : q.get("pageToken") ? [500, null]
    : [200, { items: [remoto("uno")], nextPageToken: "p2" }]
  await sincronizar({ manual: true })
  assert.equal(eventos.get(), antes)
  assert.equal(estadoSync.get().fase, "error")
})

test("borrado: 404 cuenta como hecho, otro error lo deja en cola", async () => {
  establecer([pendiente("ya", "eliminar"), pendiente("falla", "eliminar")])
  google = ({ metodo, ruta }) => metodo === "DELETE" ? [ruta.endsWith("/ya") ? 404 : 500, null]
    : ruta === "/users/me/calendarList" ? CALENDARIOS : [200, { items: [] , nextSyncToken: "s" }]
  disco.set("sync", { a: "s" })
  await sincronizar({ manual: true })
  assert.deepEqual(eventos.get().map((e) => [e.id, e.sincronizacion.pendiente]), [["l-falla", "eliminar"]])
})

test("editar de nuevo mientras sube no pierde la segunda edición", async () => {
  disco.set("sync", { a: "s" })
  establecer([local("x", { titulo: "primera", sincronizacion: { etag: "v1", pendiente: "editar" } })])
  google = ({ metodo, ruta }) => {
    if (metodo === "PATCH") {
      // El usuario guarda otra vez con la petición en vuelo.
      establecer(eventos.get().map((e) => ({ ...e, titulo: "segunda" })))
      return [200, remoto("x", "primera", "v2")]
    }
    return ruta === "/users/me/calendarList" ? CALENDARIOS
      : [200, { items: [remoto("x", "primera", "v2")], nextSyncToken: "s" }]
  }
  await sincronizar({ manual: true })
  assert.deepEqual(titulos(), ["segunda"])
  assert.equal(eventos.get()[0].sincronizacion.pendiente, "editar")
})
