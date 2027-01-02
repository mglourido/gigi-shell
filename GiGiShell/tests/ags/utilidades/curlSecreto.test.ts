// El adaptador solo expone secretos por stdin de curl, nunca en sus argumentos.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../servicios/energia/_falsos.ts"

let argumentos: string[] = []
let configuracion = ""
let salida = "respuesta"
let correcto = true
let codigo = 0

simular({
  "gi://Gio": { default: {
    SubprocessFlags: { STDIN_PIPE: 1, STDOUT_PIPE: 2, STDERR_SILENCE: 4 },
    Subprocess: { new: (argv: string[]) => {
      argumentos = argv
      return {
        communicate_utf8_async(entrada: string, _c: null, listo: (o: null, r: null) => void) {
          configuracion = entrada
          listo(null, null)
        },
        communicate_utf8_finish: () => [true, salida, ""],
        get_successful: () => correcto,
        get_exit_status: () => codigo,
      }
    } },
  } },
})

const { curlSecreto } = await import("../../../ags/utilidades/curlSecreto.ts")

beforeEach(() => {
  argumentos = []
  configuracion = ""
  salida = "respuesta"
  correcto = true
  codigo = 0
})

test("envía datos y cabeceras a curl como configuración stdin y preserva caracteres", async () => {
  const token = "token-privado"
  assert.equal(await curlSecreto(["-s", "https://ejemplo.invalid"], ['refresh_token=ab"c\\d #e'], [`Authorization: Bearer ${token}`]), "respuesta")
  assert.deepEqual(argumentos, ["curl", "-s", "https://ejemplo.invalid", "-K", "-"])
  assert.equal(configuracion, 'data = "refresh_token=ab\\"c\\\\d #e"\nheader = "Authorization: Bearer token-privado"\n')
  assert.doesNotMatch(argumentos.join(" "), new RegExp(token))
})

test("un fallo de curl rechaza la promesa con su código", async () => {
  correcto = false
  codigo = 22
  await assert.rejects(curlSecreto(["-sf", "https://ejemplo.invalid"], ["a=b"]), /curl salió con 22/)
})
