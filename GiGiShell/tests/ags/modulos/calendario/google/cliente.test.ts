// El cliente HTTP conserva su semántica y entrega la cabecera de acceso al adaptador secreto.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../../../servicios/energia/_falsos.ts"

interface Llamada {
  argumentos: string[]
  datos: string[]
  cabeceras: string[]
}

const llamadas: Llamada[] = []
const respuestas: string[] = []
let token = "token-falso"
let invalidaciones = 0

simular({
  "./autenticacion.ts": {
    obtenerAccessToken: async () => token,
    invalidarToken: () => { invalidaciones++ },
  },
  "../../../utilidades/curlSecreto.ts": {
    curlSecreto: async (argumentos: string[], datos: string[], cabeceras: string[]) => {
      llamadas.push({ argumentos, datos, cabeceras })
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
  assert.equal(llamadas[0].argumentos.includes("Bearer token-falso"), false)
})

test("la sincronización incremental incluye borrados y excluye filtros incompatibles", async () => {
  respuestas.push('{"items":[],"nextSyncToken":"s2"}\n200')
  await cliente.listarEventos("cal id", { syncToken: "s1", timeMin: "2026-03-01T00:00:00Z" })
  const url = new URL(llamadas[0].argumentos.at(-1)!)
  assert.equal(url.pathname, "/calendar/v3/calendars/cal%20id/events")
  assert.equal(url.searchParams.get("syncToken"), "s1")
  assert.equal(url.searchParams.get("showDeleted"), "true")
  assert.equal(url.searchParams.has("timeMin"), false)
  assert.equal(url.searchParams.has("orderBy"), false)
})

test("un 410 marca el syncToken para que la capa de sincronización rehaga la caché", async () => {
  respuestas.push('{"error":{"code":410}}\n410')
  const resultado = await cliente.listarEventos("principal", { syncToken: "caducado" })
  assert.deepEqual(resultado, { ok: false, estado: 410, datos: null, syncTokenCaducado: true })
})

test("un 401 invalida credenciales y reintenta una sola vez", async () => {
  respuestas.push("\n401", '{"id":"evento"}\n200')
  const resultado = await cliente.obtenerEventoRemoto("principal", "e/1")
  assert.equal(resultado.ok, true)
  assert.equal(llamadas.length, 2)
  assert.equal(invalidaciones, 1)
  assert.equal(new URL(llamadas[0].argumentos.at(-1)!).pathname, "/calendar/v3/calendars/principal/events/e%2F1")
})

test("un segundo 401 no genera un bucle de reintentos", async () => {
  respuestas.push("\n401", "\n401")
  const resultado = await cliente.listarCalendarios()
  assert.equal(resultado.estado, 401)
  assert.equal(llamadas.length, 2)
  assert.equal(invalidaciones, 1)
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
