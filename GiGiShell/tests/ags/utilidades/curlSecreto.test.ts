// Los secretos viajan a `curl` por la entrada estándar. Aquí el `curl` del sistema habla con un
// servidor local: si una versión nueva cambia cómo lee `-K -`, el cuerpo que llega deja de ser este.
import { after, test } from "node:test"
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { createServer } from "node:http"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { simular } from "../servicios/energia/_falsos.ts"

const casa = mkdtempSync(join(tmpdir(), "curl-"))
const argumentos: string[][] = []

simular({ "gi://Gio": { default: {
  SubprocessFlags: { STDIN_PIPE: 1, STDOUT_PIPE: 2, STDERR_SILENCE: 4 },
  Subprocess: { new: ([programa, ...args]: string[]) => {
    argumentos.push([programa, ...args])
    let codigo = 0, salida = ""
    const p = {
      communicate_utf8_async(entrada: string, _c: null, listo: (o: null, r: null) => void) {
        const h = spawn(programa, args, { env: { PATH: process.env.PATH, HOME: casa }, stdio: ["pipe", "pipe", "ignore"] })
        h.stdout.on("data", (d) => { salida += d })
        h.on("close", (c) => { codigo = c ?? 1; listo(null, null) })
        h.stdin.end(entrada)
      },
      communicate_utf8_finish: () => [true, salida, ""],
      get_successful: () => codigo === 0,
      get_exit_status: () => codigo,
    }
    return p
  } },
} } })
const { curlSecreto } = await import("../../../ags/utilidades/curlSecreto.ts")

const cuerpos: string[] = []
const autorizaciones: (string | undefined)[] = []
const servidor = createServer((peticion, respuesta) => {
  let cuerpo = ""
  peticion.on("data", (d) => { cuerpo += d })
  peticion.on("end", () => {
    cuerpos.push(cuerpo)
    autorizaciones.push(peticion.headers.authorization)
    respuesta.statusCode = peticion.url === "/mal" ? 401 : 200
    respuesta.end(`respuesta ${peticion.method}`)
  })
})
await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r))
const url = (ruta: string) => `http://127.0.0.1:${(servidor.address() as { port: number }).port}${ruta}`
after(() => { servidor.close(); rmSync(casa, { recursive: true, force: true }) })

const sinCurl = spawnSync("curl", ["--version"]).status !== 0

test("el secreto llega entero al servidor y no aparece en los argumentos", { skip: sinCurl }, async () => {
  const salida = await curlSecreto(["-s", "-X", "POST", url("/token")], ['refresh_token=ab"c\\d #e', "grant_type=x"])
  assert.equal(salida, "respuesta POST")
  assert.equal(cuerpos.at(-1), 'refresh_token=ab"c\\d #e&grant_type=x')
  assert.doesNotMatch(argumentos.at(-1)!.join(" "), /ab"c|refresh_token/)
})

test("una cabecera secreta llega al servidor y no aparece en los argumentos", { skip: sinCurl }, async () => {
  assert.equal(await curlSecreto(["-s", url("/yo")], [], ['Authorization: Bearer ab"c\\d']), "respuesta GET")
  assert.equal(autorizaciones.at(-1), 'Bearer ab"c\\d')
  assert.doesNotMatch(argumentos.at(-1)!.join(" "), /Bearer/)
})

test("un fallo de curl rechaza la promesa con su código", { skip: sinCurl }, async () => {
  await assert.rejects(curlSecreto(["-sf", url("/mal")], ["a=b"]), /curl salió con 22/)
})
