// El cliente HTTP conserva su semántica y entrega la cabecera de acceso al adaptador secreto.
import { after, beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../../../servicios/energia/_falsos.ts"

interface Llamada {
  argumentos: string[]
  datos: string[]
  cabeceras: string[]
}

const llamadas: Llamada[] = []
const respuestas: string[] = []
let token: string | null = "token-falso"
let invalidaciones = 0
let sinRed = false
const advertencias: string[] = []
const warnOriginal = console.warn
after(() => { console.warn = warnOriginal })

simular({
  "./autenticacion.ts": {
    obtenerAccessToken: async () => token,
    invalidarToken: () => { invalidaciones++; token = "token-nuevo" },
  },
  "../../../utilidades/curlSecreto.ts": {
    curlSecreto: async (argumentos: string[], datos: string[], cabeceras: string[]) => {
      llamadas.push({ argumentos, datos, cabeceras })
      if (sinRed) throw new Error("curl salió con 6")
      return respuestas.shift() ?? ""
    },
  },
})

const cliente = await import("../../../../../ags/modulos/calendario/google/cliente.ts")

beforeEach(() => {
  llamadas.length = 0
  respuestas.length = 0
  invalidaciones = 0
  token = "token-falso"
  sinRed = false
  advertencias.length = 0
  console.warn = (...args) => { advertencias.push(args.join(" ")) }
})

test("separa el estado HTTP del JSON y codifica parámetros y ruta", async () => {
  respuestas.push('{"items":[{"id":"a"}]}\n200')
  const resultado = await cliente.listarCalendarios()
  assert.deepEqual(resultado, {
    ok: true,
    estado: 200,
    datos: { items: [{ id: "a" }] },
    syncTokenCaducado: false,
  })
  assert.match(llamadas[0].argumentos.at(-1)!, /minAccessRole=reader/)
  assert.deepEqual(llamadas[0].cabeceras, ["Authorization: Bearer token-falso"])
  assert.doesNotMatch(llamadas[0].argumentos.join(" "), /token-falso/)
})

test("la carga inicial filtra por fecha y ordena", async () => {
  respuestas.push('{"items":[]}\n200')
  await cliente.listarEventos("personal@example.com", { timeMin: "2027-01-02T03:04:05Z" })
  const url = new URL(llamadas[0].argumentos.at(-1)!)
  assert.equal(url.pathname, "/calendar/v3/calendars/personal%40example.com/events")
  assert.equal(url.searchParams.get("timeMin"), "2027-01-02T03:04:05Z")
  assert.equal(url.searchParams.get("orderBy"), "startTime")
})

test("la sincronización incremental incluye borrados y excluye filtros incompatibles", async () => {
  respuestas.push('{"items":[],"nextSyncToken":"s2"}\n200')
  await cliente.listarEventos("cal id", { syncToken: "s /+", pageToken: "pagina 2", timeMin: "2026-03-01T00:00:00Z" })
  const url = new URL(llamadas[0].argumentos.at(-1)!)
  assert.equal(url.pathname, "/calendar/v3/calendars/cal%20id/events")
  assert.equal(url.searchParams.get("syncToken"), "s /+")
  assert.equal(url.searchParams.get("pageToken"), "pagina 2")
  assert.equal(url.searchParams.get("showDeleted"), "true")
  assert.equal(url.searchParams.has("timeMin"), false)
  assert.equal(url.searchParams.has("orderBy"), false)
})

test("un 410 marca el syncToken para que la capa de sincronización rehaga la caché", async () => {
  respuestas.push('{"error":{"code":410}}\n410')
  const resultado = await cliente.listarEventos("principal", { syncToken: "caducado" })
  assert.deepEqual(resultado, { ok: false, estado: 410, datos: null, syncTokenCaducado: true })
})

test("un 401 invalida credenciales y reintenta con el token nuevo", async () => {
  respuestas.push("\n401", '{"id":"evento"}\n200')
  const resultado = await cliente.obtenerEventoRemoto("principal", "e/1")
  assert.equal(resultado.ok, true)
  assert.deepEqual(llamadas.map((l) => l.cabeceras), [["Authorization: Bearer token-falso"], ["Authorization: Bearer token-nuevo"]])
  assert.equal(invalidaciones, 1)
  assert.equal(new URL(llamadas[0].argumentos.at(-1)!).pathname, "/calendar/v3/calendars/principal/events/e%2F1")
})

test("un segundo 401 no genera un bucle de reintentos", async () => {
  respuestas.push("\n401", "\n401")
  const resultado = await cliente.listarCalendarios()
  assert.equal(resultado.estado, 401)
  assert.equal(llamadas.length, 2)
  assert.equal(invalidaciones, 1)
  assert.doesNotMatch(advertencias.join(" "), /token-/, "los tokens no llegan al registro")
})

test("mantiene el If-Match al editar y devuelve conflictos de versión al llamador", async () => {
  respuestas.push("\n412")
  const cuerpo = { summary: "Título", start: { date: "2026-03-10" } }
  const resultado = await cliente.actualizarEventoRemoto("principal", "evento", cuerpo, '"v1"')
  assert.deepEqual(resultado, { ok: false, estado: 412, datos: null, syncTokenCaducado: false })
  assert.equal(llamadas[0].argumentos[llamadas[0].argumentos.indexOf("-X") + 1], "PATCH")
  assert.ok(llamadas[0].argumentos.includes('If-Match: "v1"'))
  assert.deepEqual(JSON.parse(llamadas[0].argumentos[llamadas[0].argumentos.indexOf("-d") + 1]), cuerpo)
})

test("un 204 sin cuerpo es un borrado correcto", async () => {
  respuestas.push("\n204")
  assert.deepEqual(await cliente.eliminarEventoRemoto("cal", "evento", '"v1"'), {
    ok: true, estado: 204, datos: null, syncTokenCaducado: false,
  })
  assert.ok(llamadas[0].argumentos.includes('If-Match: "v1"'))
})

test("sin token no se llama a curl, y sin red el estado es 0 y no un rechazo del servidor", async () => {
  token = null
  assert.equal((await cliente.listarCalendarios()).estado, 401)
  assert.equal(llamadas.length, 0)
  token = "token-falso"
  sinRed = true
  assert.deepEqual(await cliente.listarCalendarios(), { ok: false, estado: 0, datos: null, syncTokenCaducado: false })
})
