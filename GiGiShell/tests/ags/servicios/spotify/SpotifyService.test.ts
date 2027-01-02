// Respuestas de la Web API de Spotify (por `curl`): qué hace el shell con cada una. Sin red.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, entradas, execAsync, ficheros, GioProcesos, GLib, sistema, simular } from "../energia/_falsos.ts"

const CREDS = "/falso/config/gigishell/spotify-creds.json"
const TOKEN = "/falso/run/ags/spotify-token.json"
simular({
  "gi://GLib": {
    default: {
      ...GLib,
      getenv: () => "/falso/run",
      get_user_runtime_dir: () => "/falso/run",
      unlink: (r: string) => (ficheros.delete(r) ? 0 : -1),
    },
  },
  ags: { createState },
  "ags/process": { execAsync },
  "gi://Gio": { default: GioProcesos },
})
const s = await import("../../../../ags/servicios/spotify/SpotifyService.ts")

const { releerCredenciales } = await import("../../../../ags/servicios/spotify/autenticacion.ts")

const ID = "0123456789abcdefABCDEF"
let api: (url: string, argv: string[]) => string = () => "\n200"
let tokens: string = JSON.stringify({ access_token: "nuevo", expires_in: 3600 })

beforeEach(() => {
  ficheros.clear()
  ficheros.set(CREDS, JSON.stringify({ client_id: "c", client_secret: "s", refresh_token: "r" }))
  s.credencialesCambiaron()
  ejecutados.length = 0
  entradas.length = 0
  tokens = JSON.stringify({ access_token: "nuevo", expires_in: 3600 })
  sistema.responder = (argv) => {
    if (argv[0] !== "curl") return ""
    const url = argv.find((a) => a.startsWith("https://"))!
    return url.includes("accounts.") ? tokens : api(url, argv)
  }
})
const peticiones = (parte: string) => ejecutados.filter((a) => a.some((x) => x.includes(parte)))

test("sin credenciales, incompletas o corruptas no se llama a la red", async () => {
  for (const contenido of [undefined, "{}", '{"client_id":"c"}', "no json", "null"]) {
    ficheros.delete(CREDS)
    if (contenido !== undefined) ficheros.set(CREDS, contenido)
    s.credencialesCambiaron()
    assert.equal(s.hayCredenciales(), false, String(contenido))
    assert.equal(await s.getAccessToken(), null)
    assert.equal(await s.leerDispositivoActivo(), null)
  }
  assert.equal(ejecutados.length, 0)
})

test("el token se pide una vez, se reutiliza y se renueva al caducar o si la caché está rota", async () => {
  assert.equal(await s.getAccessToken(), "nuevo")
  assert.equal(await s.getAccessToken(), "nuevo")
  assert.equal(peticiones("accounts.").length, 1)
  ficheros.set(TOKEN, JSON.stringify({ access_token: "viejo", expires_at: 1 }))
  assert.equal(await s.getAccessToken(), "nuevo")
  ficheros.set(TOKEN, "a medias {")
  assert.equal(await s.getAccessToken(), "nuevo")
  assert.equal(peticiones("accounts.").length, 3)
})

test("las consultas simultáneas comparten la renovación de Spotify", async () => {
  assert.deepEqual(await Promise.all([s.getAccessToken(), s.getAccessToken()]), ["nuevo", "nuevo"])
  assert.equal(peticiones("accounts.").length, 1)
  assert.equal(releerCredenciales(), true)
  assert.equal(await s.getAccessToken(), "nuevo")
  assert.equal(peticiones("accounts.").length, 1, "releer las mismas claves conserva el token")
})

test("una renovación en vuelo no guarda un token de la cuenta anterior", async () => {
  let responderAnterior!: (valor: string) => void
  const anterior = new Promise<string>((resolver) => { responderAnterior = resolver })
  sistema.responder = () => anterior
  const resultadoAnterior = s.getAccessToken()

  ficheros.set(CREDS, JSON.stringify({ client_id: "c", client_secret: "s", refresh_token: "r2" }))
  assert.equal(releerCredenciales(), true)
  sistema.responder = () => JSON.stringify({ access_token: "segunda-cuenta", expires_in: 3600 })
  assert.equal(await s.getAccessToken(), "segunda-cuenta")
  responderAnterior(JSON.stringify({ access_token: "primera-cuenta", expires_in: 3600 }))
  assert.equal(await resultadoAnterior, null)
  assert.equal(await s.getAccessToken(), "segunda-cuenta")
})

test("un rechazo o una respuesta que no es JSON al refrescar no dan token", async () => {
  for (const respuesta of ['{"error":"invalid_grant"}', "<html>502</html>", ""]) {
    tokens = respuesta
    assert.equal(await s.getAccessToken(), null, respuesta)
  }
  assert.equal(ficheros.has(TOKEN), false)
})

test("«me gusta»: cada código HTTP tiene su significado", async () => {
  for (const [salida, esperado] of [
    ["[true]\n200", "liked"], ["[false]\n200", "unliked"], ["{}\n401", "denied"], ["{}\n403", "denied"],
    ["{}\n429", "unavailable"], ["<html>\n200", "unavailable"], ["\n000", "unavailable"], ["", "unavailable"],
  ]) {
    api = () => salida
    assert.equal(await s.isLiked(ID), esperado, salida)
  }
  assert.ok(peticiones(`/me/library/contains?uris=spotify%3Atrack%3A${ID}`).length)
})

test("las llamadas autenticadas envían el bearer por stdin y lo omiten de argv", async () => {
  api = (url) => url.includes("/contains") ? "[true]\n200"
    : url.includes("/player") ? '{"device":{"name":"PC","type":"Computer"}}\n200' : "204"
  assert.equal(await s.isLiked(ID), "liked")
  assert.equal(await s.setLiked(ID, true), true)
  assert.deepEqual(await s.leerDispositivoActivo(), { nombre: "PC", tipo: "Computer" })
  assert.ok(ejecutados.every((argv) => !argv.join(" ").includes("Bearer nuevo")))
  assert.equal(entradas.filter((entrada) => entrada.includes('header = "Authorization: Bearer nuevo"')).length, 3)
})

test("guardar y quitar usan PUT y DELETE, y solo un 2xx es éxito", async () => {
  api = () => "200"
  assert.equal(await s.setLiked(ID, true), true)
  assert.ok(ejecutados.at(-1)!.includes("PUT"))
  api = () => "403"
  assert.equal(await s.setLiked(ID, false), false)
  assert.ok(ejecutados.at(-1)!.includes("DELETE"))
})

test("dispositivo activo: 204 o error es «nada»", async () => {
  api = () => '{"device":{"name":"Móvil","type":"Smartphone"}}\n200'
  assert.deepEqual(await s.leerDispositivoActivo(), { nombre: "Móvil", tipo: "Smartphone" })
  api = () => "\n204"
  assert.equal(await s.leerDispositivoActivo(), null)
  api = () => { throw new Error("sin red") }
  assert.equal(await s.leerDispositivoActivo(), null)
})

test("al refrescar, el secreto y el refresh token entran por stdin y no como argumentos", async () => {
  ficheros.set(CREDS, JSON.stringify({ client_id: "c", client_secret: 'se"cre\\to', refresh_token: "refresco-largo" }))
  s.credencialesCambiaron()
  entradas.length = 0
  assert.equal(await s.getAccessToken(), "nuevo")
  const argumentos = ejecutados.flat().join("\n")
  assert.ok(!argumentos.includes("cre") && !argumentos.includes("refresco-largo"), argumentos)
  assert.equal(entradas[0], 'data = "refresh_token=refresco-largo"\ndata = "client_secret=se\\"cre\\\\to"\n')
})
