import assert from "node:assert/strict"
import { after, beforeEach, test } from "node:test"
import { ejecutados, execAsync, simular, sistema } from "../../../servicios/energia/_falsos.ts"

let token: string | null = "token-uno"
let invalidaciones = 0
let fallaAlLanzar = false
const advertencias: string[] = []
const warnOriginal = console.warn
simular({
  "ags/process": { execAsync: (argv: string[]) => {
    if (fallaAlLanzar) throw new Error("curl no está instalado")
    return execAsync(argv)
  } },
  "./autenticacion.ts": {
    obtenerAccessToken: async () => token,
    invalidarToken: () => { invalidaciones++; token = "token-dos" },
  },
})
const api = await import("../../../../../ags/modulos/calendario/google/cliente.ts")
after(() => { console.warn = warnOriginal })

beforeEach(() => {
  token = "token-uno"
  invalidaciones = 0
  fallaAlLanzar = false
  ejecutados.length = 0
  advertencias.length = 0
  console.warn = (...args) => { advertencias.push(args.join(" ")) }
  sistema.responder = () => "{\"items\":[]}\n200"
})

test("la lista inicial incluye filtros de tiempo y la incremental no mezcla filtros prohibidos", async () => {
  await api.listarEventos("personal@example.com", { timeMin: "2027-01-02T03:04:05Z" })
  const inicial = ejecutados[0].at(-1)!
  assert.ok(inicial.startsWith("https://www.googleapis.com/calendar/v3/calendars/personal%40example.com/events?"))
  const qInicial = new URL(inicial).searchParams
  assert.equal(qInicial.get("timeMin"), "2027-01-02T03:04:05Z")
  assert.equal(qInicial.get("orderBy"), "startTime")
  assert.equal(qInicial.get("showDeleted"), "true")

  await api.listarEventos("personal@example.com", { syncToken: "sync /+", pageToken: "pagina 2", timeMin: "ignorar" })
  const qIncremental = new URL(ejecutados[1].at(-1)!).searchParams
  assert.equal(qIncremental.get("syncToken"), "sync /+")
  assert.equal(qIncremental.get("pageToken"), "pagina 2")
  assert.equal(qIncremental.get("timeMin"), null)
  assert.equal(qIncremental.get("orderBy"), null)
})

test("un 401 invalida y reintenta una sola vez con el token nuevo", async () => {
  let llamada = 0
  sistema.responder = () => ++llamada === 1 ? "\n401" : "{\"items\":[1]}\n200"
  const r = await api.listarCalendarios()
  assert.deepEqual(r, { ok: true, estado: 200, datos: { items: [1] }, syncTokenCaducado: false })
  assert.equal(invalidaciones, 1)
  assert.equal(ejecutados.length, 2)
  assert.ok(ejecutados[0].includes("Authorization: Bearer token-uno"))
  assert.ok(ejecutados[1].includes("Authorization: Bearer token-dos"))

  llamada = 0
  ejecutados.length = 0
  invalidaciones = 0
  sistema.responder = () => { llamada++; return "\n401" }
  const segundo401 = await api.listarCalendarios()
  assert.deepEqual([segundo401.estado, segundo401.ok, llamada, invalidaciones], [401, false, 2, 1])
  assert.ok(advertencias.every((mensaje) => !mensaje.includes("token-uno") && !mensaje.includes("token-dos")))
})

test("un 410 marca el syncToken como caducado y una respuesta vacía 204 es válida", async () => {
  sistema.responder = () => "\n410"
  assert.deepEqual(await api.listarCalendarios(), { ok: false, estado: 410, datos: null, syncTokenCaducado: true })
  sistema.responder = () => "\n204"
  assert.deepEqual(await api.eliminarEventoRemoto("cal", "evento", "etag-v1"), {
    ok: true, estado: 204, datos: null, syncTokenCaducado: false,
  })
  assert.ok(ejecutados[1].includes("If-Match: etag-v1"))
})

test("sin token, curl caído o curl ausente no se interpreta como una respuesta HTTP", async () => {
  token = null
  assert.deepEqual(await api.listarCalendarios(), { ok: false, estado: 401, datos: null, syncTokenCaducado: false })
  assert.equal(ejecutados.length, 0)

  token = "token-uno"
  sistema.responder = () => { throw new Error("sin conexión") }
  assert.equal((await api.listarCalendarios()).estado, 0)
  fallaAlLanzar = true
  assert.equal((await api.listarCalendarios()).estado, 0)
})
