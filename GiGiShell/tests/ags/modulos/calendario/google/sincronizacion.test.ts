// La orquestación entera (cola de subida, cliente HTTP, mapeo y fusión reales) con un `curl`, un
// estado y un disco de mentira: no sale ninguna petición ni se toca $HOME.
import { test, beforeEach } from "node:test"
import assert from "node:assert/strict"
import { simular, createState, GLib, execAsync, sistema, ejecutados } from "../../../servicios/energia/_falsos.ts"

const [eventos, establecer] = createState<any[]>([])
const disco = new Map<string, any>()
let guardadoCorrecto = true
const guardados: string[] = []
let ids = 0
let mutacionesAvisadas = 0

simular({
  "gi://GLib": { default: GLib },
  "ags": { createState },
  "ags/process": { execAsync },
  "../estado.ts": {
    eventos, reemplazarEventos: establecer, avisarMutacionLocal: () => { mutacionesAvisadas++ },
    persistirEventos: async () => { guardados.push("eventos"); return guardadoCorrecto },
  },
  "../persistencia/repositorio.ts": { RUTA_SYNC: "sync", generarId: () => `nuevo-${++ids}` },
  "./autenticacion.ts": {
    hayCuentaConfigurada: () => true,
    obtenerAccessToken: async () => "token-falso",
    invalidarToken: () => {},
  },
  "../../../utilidades/curlSecreto.ts": {
    curlSecreto: (argumentos: string[]) => execAsync(["curl", ...argumentos]),
  },
  "../../../servicios/almacenamiento/json.ts": {
    cargarJsonCrudo: (ruta: string) => disco.get(ruta) ?? null,
    saveJsonAsync: (ruta: string, datos: unknown, _etiqueta: string, _modo: unknown, terminar: (ok: boolean) => void) => {
      guardados.push(ruta)
      disco.set(ruta, structuredClone(datos))
      terminar(true)
    },
  },
})
const { sincronizar, sincronizarTrasEdicion, estadoSync } = await import("../../../../../ags/modulos/calendario/google/sincronizacion.ts")

interface Peticion { metodo: string; ruta: string; q: URLSearchParams; siCoincide?: string }
const peticiones: Peticion[] = []
/** Cada test decide qué contesta Google: `[estado, cuerpo]`. */
let google: (p: Peticion) => [number, unknown]
sistema.responder = (argv) => {
  if (argv[0] !== "curl") return ""
  const url = new URL(argv.at(-1)!)
  const p: Peticion = {
    metodo: argv[argv.indexOf("-X") + 1], ruta: url.pathname.replace("/calendar/v3", ""), q: url.searchParams,
    siCoincide: argv.find((a) => a.startsWith("If-Match: "))?.slice("If-Match: ".length),
  }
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
  guardados.length = 0
  guardadoCorrecto = true
  mutacionesAvisadas = 0
  peticiones.length = 0
  ejecutados.length = 0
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
  assert.deepEqual(guardados, ["eventos", "sync"])
  assert.deepEqual(disco.get("sync"), { a: "s1" })
  assert.equal(estadoSync.get().fase, "actualizado")
})

test("una descarga que alcanza el límite de páginas conserva la copia y el cursor", async () => {
  establecer([local("existente")])
  disco.set("sync", { a: "cursor-anterior" })
  let paginas = 0
  google = ({ ruta }) => ruta === "/users/me/calendarList" ? CALENDARIOS
    : [200, { items: [remoto("parcial")], nextPageToken: String(++paginas) }]
  await sincronizar({ forzarCompleta: true })
  assert.equal(paginas, 40)
  assert.deepEqual(titulos(), ["existente"])
  assert.deepEqual(disco.get("sync"), { a: "cursor-anterior" })
  assert.equal(estadoSync.get().fase, "error")
})

test("si falla el guardado de eventos, el cursor no avanza", async () => {
  disco.set("sync", { a: "cursor-anterior" })
  guardadoCorrecto = false
  google = ({ ruta }) => ruta === "/users/me/calendarList" ? CALENDARIOS
    : [200, { items: [remoto("nuevo")], nextSyncToken: "cursor-nuevo" }]
  await sincronizar({ manual: true })
  assert.deepEqual(guardados, ["eventos"])
  assert.deepEqual(disco.get("sync"), { a: "cursor-anterior" })
  assert.equal(estadoSync.get().fase, "error")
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

test("una edición con otra pasada en curso vuelve a subir con el etag nuevo", async () => {
  disco.set("sync", { a: "s" })
  establecer([pendiente("x", "editar")])
  let siguiente: Promise<void> | undefined
  let version = "v1"
  let titulo = "x"
  google = ({ metodo, ruta }) => {
    if (metodo === "PATCH") {
      if (version === "v1") {
        establecer(eventos.get().map((e) => ({ ...e, titulo: "segunda" })))
        siguiente = sincronizarTrasEdicion()
        version = "v2"
      } else {
        titulo = "segunda"
        version = "v3"
      }
      return [200, remoto("x", titulo, version)]
    }
    return ruta === "/users/me/calendarList" ? CALENDARIOS
      : [200, { items: [remoto("x", titulo, version)], nextSyncToken: "s" }]
  }

  await sincronizar({ manual: true })
  assert.ok(siguiente)
  await siguiente
  assert.deepEqual(escrituras(), [["PATCH", "v1"], ["PATCH", "v2"]])
  assert.deepEqual(estados(), [["segunda", undefined, "v3"]])
})

/** Google con un solo evento, `alla` (`null` = ya no está): exige su etag para escribirlo. */
function conEvento(alla: ReturnType<typeof remoto> | null) {
  disco.set("sync", { a: "s" })
  google = ({ metodo, ruta, siCoincide }) => {
    if (ruta === "/users/me/calendarList") return CALENDARIOS
    if (ruta.endsWith("/events")) {
      return metodo === "POST" ? [200, { id: "copia-remota", etag: "c1" }] : [200, { items: [], nextSyncToken: "s" }]
    }
    if (metodo === "GET") return alla ? [200, alla] : [404, null]
    if (!alla) return [410, null]
    if (siCoincide !== alla.etag) return [412, null]
    return metodo === "DELETE" ? [204, null] : [200, { ...alla, etag: "v9" }]
  }
}
const escrituras = () => peticiones.filter((p) => p.metodo !== "GET").map((p) => [p.metodo, p.siCoincide])
const avisos = () => ejecutados.filter((a) => a.includes("string:x-gigishell-event:calendario.conflicto")).length
const estados = () => eventos.get().map((e) => [e.titulo, e.sincronizacion.pendiente, e.sincronizacion.etag])

test("editar y borrar van condicionados a la versión conocida", async () => {
  establecer([pendiente("x", "editar")])
  conEvento(remoto("x", "x", "v1"))
  await sincronizar({ manual: true })
  establecer([pendiente("x", "eliminar")])
  await sincronizar({ manual: true })
  assert.deepEqual(escrituras(), [["PATCH", "v1"], ["DELETE", "v1"]])
  assert.deepEqual(eventos.get(), [])
  assert.equal(avisos(), 0)
})

test("cambiado también en Google: gana Google y lo de aquí queda como copia, una sola vez", async () => {
  establecer([local("x", { titulo: "mío", sincronizacion: { etag: "v1", pendiente: "editar" } })])
  conEvento(remoto("x", "del móvil", "v2"))
  await sincronizar({ manual: true })
  assert.deepEqual(estados(), [["del móvil", undefined, "v2"], ["mío (copia)", "crear", undefined]])
  assert.equal(mutacionesAvisadas, 1, "la copia pide otra pasada")
  assert.equal(eventos.get()[0].id, "l-x")
  assert.equal(avisos(), 1)
  await sincronizar({ manual: true })
  await sincronizar({ manual: true })
  assert.deepEqual(estados(), [["del móvil", undefined, "v2"], ["mío (copia)", undefined, "c1"]])
  assert.equal(mutacionesAvisadas, 1)
  assert.equal(avisos(), 1)
})

test("respuesta perdida: si allí ya está lo de aquí no hay copia", async () => {
  establecer([pendiente("x", "editar")])
  conEvento(remoto("x", "x", "v2"))
  await sincronizar({ manual: true })
  assert.deepEqual(estados(), [["x", undefined, "v2"]])
  assert.equal(avisos(), 0)
})

test("borrar algo que cambió allí lo recupera; si ya no está, o no cambió nada visible, se borra", async () => {
  establecer([pendiente("x", "eliminar")])
  conEvento(remoto("x", "del móvil", "v2"))
  await sincronizar({ manual: true })
  assert.deepEqual(estados(), [["del móvil", undefined, "v2"]])
  assert.equal(avisos(), 1)

  for (const alla of [null, remoto("x", "x", "v2")]) {
    establecer([pendiente("x", "eliminar")])
    conEvento(alla)
    await sincronizar({ manual: true })
    assert.deepEqual(eventos.get(), [], String(alla?.etag))
  }
  assert.equal(avisos(), 1)
})

test("editar algo borrado en Google lo conserva como copia", async () => {
  for (const alla of [null, { ...remoto("x", "x", "v2"), status: "cancelled" }]) {
    establecer([pendiente("x", "editar")])
    conEvento(alla)
    await sincronizar({ manual: true })
    assert.deepEqual(estados(), [["x (copia)", "crear", undefined]])
  }
})

test("sin versión guardada no se escribe a ciegas", async () => {
  establecer([local("x", { titulo: "mío", sincronizacion: { pendiente: "editar" } })])
  conEvento(remoto("x", "del móvil", "v2"))
  await sincronizar({ manual: true })
  assert.deepEqual(escrituras(), [])
  assert.deepEqual(titulos(), ["del móvil", "mío (copia)"])
})

test("si no se puede consultar lo de allí, sigue en cola sin tocar nada", async () => {
  disco.set("sync", { a: "s" })
  establecer([pendiente("x", "editar")])
  google = ({ metodo, ruta }) => ruta === "/users/me/calendarList" ? CALENDARIOS
    : ruta.endsWith("/events") ? [200, { items: [], nextSyncToken: "s" }]
    : metodo === "PATCH" ? [412, null] : [503, null]
  await sincronizar({ manual: true })
  assert.deepEqual(estados(), [["x", "editar", "v1"]])
})
