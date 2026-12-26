// Vincular Spotify: las claves viajan por entorno (nunca en argv), cancelar es SIGTERM y cualquier
// cambio invalida la caché de la cuenta anterior.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, simular } from "../energia/_falsos.ts"

let hay = false, cambios = 0
const borrados: string[] = []
const lanzados: any[] = []
let fallar = false
let terminar: (codigo: number, stderr?: string) => void = () => {}
class SubprocessLauncher {
  env: Record<string, string> = {}
  setenv(k: string, v: string) { this.env[k] = v }
  spawnv(argv: string[]) {
    if (fallar) throw new Error("sin bash")
    let codigo = 0, err = ""
    const p = {
      argv, env: this.env, senales: [] as number[],
      communicate_utf8_async(_a: unknown, _b: unknown, cb: any) {
        terminar = (c, s = "") => { codigo = c; err = s; cb(p, {}) }
      },
      communicate_utf8_finish: () => [true, "", err],
      get_if_exited: () => true, get_exit_status: () => codigo,
      send_signal: (n: number) => p.senales.push(n),
    }
    lanzados.push(p)
    return p
  }
}
simular({
  "gi://GLib": { default: { ...GLib, unlink: (r: string) => borrados.push(r) } },
  "gi://Gio": { default: { SubprocessFlags: { STDERR_PIPE: 1, STDOUT_SILENCE: 2 }, SubprocessLauncher } },
  ags: { createState },
  "./SpotifyService": {
    CREDS_FILE: "/falso/config/gigishell/spotify-creds.json",
    credencialesCambiaron: () => cambios++, hayCredenciales: () => hay,
  },
})
const m = await import("../../../../ags/servicios/spotify/vinculacion.ts")
beforeEach(() => { lanzados.length = 0; borrados.length = 0; cambios = 0; hay = false; fallar = false })

test("claves con formato raro no llegan a lanzar nada", () => {
  for (const [a, b] of [["", "abc"], ["abc", "a b"], ["a&b", "c"]]) m.vincularSpotify(a, b)
  assert.equal(lanzados.length, 0)
  assert.notEqual(m.errorVinculacion.get(), "")
})

test("lanza el script con las claves en el entorno y refleja el resultado", () => {
  m.vincularSpotify(" idfalso1 ", "secretofalso2\n")
  m.vincularSpotify("otra", "vez")
  assert.equal(lanzados.length, 1)
  assert.deepEqual(lanzados[0].argv, ["bash", "/falso/config/ags/scripts/spotify-auth.sh"])
  assert.deepEqual(lanzados[0].env, { SPOTIFY_CLIENT_ID: "idfalso1", SPOTIFY_CLIENT_SECRET: "secretofalso2" })
  assert.deepEqual([m.vinculacionEnCurso.get(), m.errorVinculacion.get()], [true, ""])
  m.desvincularSpotify()
  assert.deepEqual(borrados, [], "no se desvincula a medias de vincular")
  hay = true
  terminar(0)
  assert.deepEqual([m.vinculacionEnCurso.get(), m.spotifyVinculado.get(), m.errorVinculacion.get(), cambios], [false, true, "", 1])
})

test("un fallo enseña la última línea del error; cancelar no es un fallo", () => {
  m.vincularSpotify("a1", "b2")
  terminar(1, "aviso\nEl puerto está ocupado\n\n")
  assert.equal(m.errorVinculacion.get(), "El puerto está ocupado")
  m.vincularSpotify("a1", "b2")
  m.cancelarVinculacion()
  assert.deepEqual(lanzados[1].senales, [15])
  terminar(130, "interrumpido")
  assert.equal(m.errorVinculacion.get(), "")
})

test("si no se puede lanzar, se dice y no se queda esperando", () => {
  fallar = true
  m.vincularSpotify("a1", "b2")
  assert.equal(m.vinculacionEnCurso.get(), false)
  assert.notEqual(m.errorVinculacion.get(), "")
})

test("desvincular borra las credenciales y avisa al servicio", () => {
  m.desvincularSpotify()
  assert.deepEqual(borrados, ["/falso/config/gigishell/spotify-creds.json"])
  assert.equal(cambios, 1)
  assert.equal(m.spotifyVinculado.get(), false)
})

test("al volver a mirar se olvida la cuenta anterior y se publica si hay claves", () => {
  hay = true
  m.sincronizarVinculacion()
  assert.deepEqual([cambios, m.spotifyVinculado.get()], [1, true])
  hay = false
  m.sincronizarVinculacion()
  assert.deepEqual([cambios, m.spotifyVinculado.get()], [2, false])
})
