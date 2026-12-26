// spotify-auth.sh y google-calendar-auth.sh: qué se pide, qué se guarda y con qué permisos. La red
// es falsa y el servidor local de retorno también, salvo en su propio test (puerto local libre).
import { after, beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync, rmSync, statSync } from "node:fs"
import { join } from "node:path"
import { consola } from "./_consola.ts"

const python = (process.env.PATH ?? "").split(":").map((d) => `${d}/python3`)
  .find((r) => { try { return statSync(r).isFile() } catch { return false } })!
const comunes = ["cat", "mktemp", "rm", "mkdir", "chmod", "mv", "dirname", "seq", "sleep"]

const spotify = consola("spotify-auth.sh", comunes)
const google = consola("google-calendar-auth.sh", comunes)
for (const c of [spotify, google]) {
  c.falso("xdg-open")
  c.falso("curl", `[[ " $* " == *@-* ]] && cat > "$HOME/curl.stdin"; [[ -n "\${FALLA_RED:-}" ]] && exit 28; printf '%s' "$RESPUESTA"`)
}
// Python real salvo para el servidor de retorno, que se sustituye por su resultado.
spotify.falso("python3", `if [[ "$1" == - && $# == 1 ]]; then printf '%s\\n' "$RETORNO"; exit 0; fi; exec ${python} "$@"`)
google.falso("python3", `if [[ "$1" == - && $# == 3 ]]; then echo 4321 > "$3/port"; [[ -z "$RETORNO" ]] || printf '%s' "$RETORNO" > "$3/result.json"; exit 0; fi; exec ${python} "$@"`)
after(() => { spotify.borrar(); google.borrar() })
beforeEach(() => { for (const c of [spotify, google]) rmSync(join(c.casa, "config"), { recursive: true, force: true }) })

const SP = "config/gigishell/spotify-creds.json"
const GO = "config/gigishell/google-calendar-creds.json"
const ID = { SPOTIFY_CLIENT_ID: "id-falso", SPOTIFY_CLIENT_SECRET: "secreto-falso" }
const modo = (casa: string, r: string) => statSync(join(casa, r)).mode & 0o777
const orden = (c: typeof spotify, n: string) => c.ordenes().find((o) => o[0] === n)!

test("Spotify: autoriza, canjea el código y guarda las credenciales con 600", () => {
  const r = spotify.ejecutar([], "", { ...ID, RETORNO: '{"code":"COD","error":""}', RESPUESTA: '{"refresh_token":"R"}' })
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(spotify.leer(SP)), { client_id: "id-falso", client_secret: "secreto-falso", refresh_token: "R" })
  assert.equal(modo(spotify.casa, SP), 0o600)
  assert.equal(orden(spotify, "xdg-open")[1], "https://accounts.spotify.com/authorize?client_id=id-falso&response_type=code"
    + "&redirect_uri=http%3A%2F%2F127.0.0.1%3A8888%2Fcallback"
    + "&scope=user-library-read%20user-library-modify%20user-read-playback-state%20user-modify-playback-state")
  const curl = orden(spotify, "curl")
  for (const dato of ["grant_type=authorization_code", "code=COD", "https://accounts.spotify.com/api/token"]) assert.ok(curl.includes(dato), dato)
})

test("Spotify: pide id y secreto si no vienen en el entorno", () => {
  const r = spotify.ejecutar([], "escrito\noculto\n", { RETORNO: '{"code":"C"}', RESPUESTA: '{"refresh_token":"R"}' })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(JSON.parse(spotify.leer(SP)).client_id, "escrito")
})

test("Spotify: cualquier fallo sale sin guardar nada y sin restos", () => {
  const casos: [Record<string, string>, RegExp][] = [
    [{ RETORNO: '{"code":"","error":""}' }, /no devolvió un código/],
    [{ RETORNO: '{"code":"","error":"timeout"}' }, /tiempo de espera/],
    [{ RETORNO: '{"code":"C"}', FALLA_RED: "1" }, /conexión/],
    [{ RETORNO: '{"code":"C"}', RESPUESTA: '{"error":"invalid_grant"}' }, /invalid_grant/],
    [{ RETORNO: '{"code":"C"}', RESPUESTA: "<html>" }, /no devolvió refresh_token/],
  ]
  for (const [env, mensaje] of casos) {
    const r = spotify.ejecutar([], "", { ...ID, ...env })
    assert.equal(r.status, 1)
    assert.match(r.stderr, mensaje)
    assert.equal(spotify.existe(SP), false)
  }
})

test("Google: PKCE, estado y credenciales con 600", () => {
  const r = google.ejecutar([], "mi-id\nmi-secreto\n", { RETORNO: '{"code":"COD"}', RESPUESTA: '{"refresh_token":"R"}' })
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(JSON.parse(google.leer(GO)), { client_id: "mi-id", client_secret: "mi-secreto", refresh_token: "R" })
  assert.equal(modo(google.casa, GO), 0o600)
  const url = new URL(orden(google, "xdg-open")[1])
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth")
  assert.deepEqual(["client_id", "redirect_uri", "scope", "code_challenge_method", "access_type", "prompt"].map((k) => url.searchParams.get(k)),
    ["mi-id", "http://127.0.0.1:4321", "https://www.googleapis.com/auth/calendar", "S256", "offline", "consent"])
  assert.ok(url.searchParams.get("state")!.length >= 24)
  const curl = orden(google, "curl")
  const verificador = curl.find((a) => a.startsWith("code_verifier="))!.slice(14)
  assert.equal(verificador.length >= 43, true)
  assert.ok(curl.includes("client_secret@-"))
  assert.equal(google.leer("curl.stdin"), "mi-secreto")
})

test("Google: sin secreto no se manda; sin id, respuesta o token no se guarda", () => {
  const ok = google.ejecutar([], "mi-id\n\n", { RETORNO: '{"code":"C"}', RESPUESTA: '{"refresh_token":"R"}' })
  assert.equal(ok.status, 0, ok.stderr)
  assert.equal(orden(google, "curl").some((a) => a.startsWith("client_secret")), false)
  rmSync(join(google.casa, GO))
  const casos: [string, Record<string, string>][] = [
    ["\n\n", {}],
    ["id\n\n", { RETORNO: "" }],
    ["id\n\n", { RETORNO: '{"error":"estado no coincide"}' }],
    ["id\n\n", { RETORNO: '{"code":"C"}', FALLA_RED: "1" }],
    ["id\n\n", { RETORNO: '{"code":"C"}', RESPUESTA: "no-json" }],
    ["id\n\n", { RETORNO: '{"code":"C"}', RESPUESTA: "{}" }],
  ]
  for (const [entrada, env] of casos) {
    assert.equal(google.ejecutar([], entrada, { RETORNO: "", RESPUESTA: "", ...env }).status, 1)
    assert.equal(google.existe(GO), false)
  }
})

test("Spotify: el servidor de retorno distingue código, rechazo y tiempo agotado", () => {
  const guion = readFileSync(new URL("../../../ags/scripts/spotify-auth.sh", import.meta.url), "utf8")
  const servidor = guion.match(/<<'PY'[^\n]*\n([\s\S]*?)\nPY\n/)![1]
  // El mismo servidor de la biblioteca, en un puerto libre; sin petición, el plazo vence enseguida.
  const preludio = `
import http.server, os, threading, urllib.request
RUTA = os.environ.get("RUTA", "")
class Prueba(http.server.HTTPServer):
    timeout = property(lambda s: 5 if RUTA else 0.05, lambda s, v: None)
    def __init__(self, direccion, manejador):
        super().__init__(("127.0.0.1", 0), manejador)
        if RUTA:
            url = f"http://127.0.0.1:{self.server_port}{RUTA}"
            threading.Thread(target=lambda: urllib.request.urlopen(url, timeout=5).read()).start()
http.server.HTTPServer = Prueba
`
  const retorno = (RUTA: string) => {
    const r = spawnSync(python, ["-I", "-c", preludio + servidor], { env: { RUTA }, encoding: "utf8", timeout: 20_000 })
    assert.equal(r.status, 0, r.stderr)
    return JSON.parse(r.stdout)
  }
  assert.deepEqual(retorno("/callback?code=COD"), { code: "COD", error: "" })
  assert.deepEqual(retorno("/callback?error=access_denied"), { code: "", error: "access_denied" })
  assert.deepEqual(retorno(""), { code: "", error: "timeout" })
})

test("ningún secreto ni token viaja en los argumentos de un programa (se ven con `ps`)", () => {
  // Con comillas y barra: tienen que llegar tal cual al JSON y a la entrada de curl.
  const secreto = 'se"cre\\to-largo', refresh = "refresco-largo"
  const respuesta = JSON.stringify({ refresh_token: refresh })
  const casos = [
    { c: spotify, ruta: SP, r: () => spotify.ejecutar([], "", { SPOTIFY_CLIENT_ID: "id", SPOTIFY_CLIENT_SECRET: secreto, RETORNO: '{"code":"C"}', RESPUESTA: respuesta }) },
    { c: google, ruta: GO, r: () => google.ejecutar([], `id\n${secreto}\n`, { RETORNO: '{"code":"C"}', RESPUESTA: respuesta }) },
  ]
  for (const { c, ruta, r } of casos) {
    const fin = r()
    assert.equal(fin.status, 0, fin.stderr)
    assert.deepEqual(JSON.parse(c.leer(ruta)), { client_id: "id", client_secret: secreto, refresh_token: refresh })
    assert.equal(c.leer("curl.stdin"), secreto)
    const argumentos = c.ordenes().flat().join("\n")
    assert.equal(argumentos.includes(secreto), false, "el secreto está en los argumentos")
    assert.equal(argumentos.includes(refresh), false, "el refresh token está en los argumentos")
  }
})
