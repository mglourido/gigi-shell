import { test, beforeEach } from "node:test"
import assert from "node:assert/strict"
import { simular, GLib, execAsync, ejecutados, entradas, GioProcesos, sistema } from "../../../servicios/energia/_falsos.ts"

const disco = new Map<string, any>()
let runtime: string | null = "/falso/runtime"
simular({
  "gi://GLib": { default: { ...GLib, getenv: () => runtime, unlink: (r: string) => disco.delete(r) } },
  "ags/process": { execAsync },
  "gi://Gio": { default: GioProcesos },
  "../../../servicios/almacenamiento/json.ts": {
    rutaConfig: (n: string) => `/falso/${n}`,
    cargarJsonCrudo: (r: string) => disco.get(r) ?? null,
    saveJsonAsync: (r: string, datos: unknown) => void disco.set(r, datos),
  },
})
const { obtenerAccessToken, hayCuentaConfigurada, invalidarToken } =
  await import("../../../../../ags/modulos/calendario/google/autenticacion.ts")

const CREDS = "/falso/google-calendar-creds.json"
const TOKEN = "/falso/runtime/ags/google-calendar-token.json"
const ahora = () => Math.floor(Date.now() / 1000)
const conCuenta = () => disco.set(CREDS, { client_id: "id-falso", client_secret: "", refresh_token: "refresco-falso" })

beforeEach(() => {
  runtime = "/falso/runtime"
  invalidarToken()
  disco.clear()
  ejecutados.length = 0
  sistema.responder = () => JSON.stringify({ access_token: "nuevo", expires_in: 3600 })
})

test("sin credenciales o incompletas no hay cuenta ni petición", async () => {
  for (const creds of [undefined, "roto", {}, { client_id: "x" }]) {
    disco.set(CREDS, creds)
    assert.equal(hayCuentaConfigurada(), false)
    assert.equal(await obtenerAccessToken(), null)
  }
  assert.equal(ejecutados.length, 0)
})

test("reutiliza el token vigente y refresca el que está a punto de caducar", async () => {
  conCuenta()
  disco.set(TOKEN, { accessToken: "viejo", expiraEn: ahora() + 600 })
  assert.equal(await obtenerAccessToken(), "viejo")
  disco.set(TOKEN, { accessToken: "viejo", expiraEn: ahora() + 60 })
  assert.equal(await obtenerAccessToken(), "nuevo")
  assert.equal(disco.get(TOKEN).accessToken, "nuevo")
})

test("invalidar obliga a refrescar, y los refrescos simultáneos se funden en uno", async () => {
  conCuenta()
  disco.set(TOKEN, { accessToken: "viejo", expiraEn: ahora() + 600 })
  invalidarToken()
  const tokens = await Promise.all([obtenerAccessToken(), obtenerAccessToken()])
  assert.deepEqual(tokens, ["nuevo", "nuevo"])
  assert.equal(ejecutados.length, 1)
})

test("un rechazo, una respuesta que no es JSON o un curl caído dan null", async () => {
  conCuenta()
  for (const responder of [
    () => JSON.stringify({ error: "invalid_grant" }),
    () => "<html>portal cautivo</html>",
    () => { throw new Error("sin red") },
  ]) {
    sistema.responder = responder
    assert.equal(await obtenerAccessToken(), null)
  }
  assert.equal(disco.has(TOKEN), false)
})

test("al refrescar, el secreto y el refresh token entran por stdin y no como argumentos", async () => {
  disco.set(CREDS, { client_id: "id-falso", client_secret: "secreto-largo", refresh_token: "refresco-largo" })
  invalidarToken()
  entradas.length = 0
  assert.equal(await obtenerAccessToken(), "nuevo")
  const argumentos = ejecutados.flat().join("\n")
  assert.ok(!argumentos.includes("secreto-largo") && !argumentos.includes("refresco-largo"), argumentos)
  assert.equal(entradas[0], 'data = "client_secret=secreto-largo"\ndata = "refresh_token=refresco-largo"\n')
})

test("sin runtime XDG absoluto reutiliza el token en memoria y lo invalida", async () => {
  conCuenta()
  for (const valor of [null, "", "relativo"]) {
    runtime = valor
    invalidarToken()
    const peticiones = ejecutados.length
    assert.equal(await obtenerAccessToken(), "nuevo")
    assert.equal(await obtenerAccessToken(), "nuevo")
    assert.equal(ejecutados.length, peticiones + 1)
    assert.deepEqual([...disco.keys()], [CREDS])
  }
})
