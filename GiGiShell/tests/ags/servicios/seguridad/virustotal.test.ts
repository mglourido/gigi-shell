import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, createState, simular } from "../energia/_falsos.ts"

const lanzados: string[][] = []
const entradas: string[] = []
const guardados: unknown[][] = []
let respuesta = "200"
let curlFalla = false
let discoLleno = false
let existe = false
simular({
  "gi://GLib": { default: { ...GLib, file_test: () => existe, unlink: () => { existe = false } } },
  "gi://Gio": { default: {
    SubprocessFlags: { STDIN_PIPE: 1, STDOUT_PIPE: 2, STDERR_SILENCE: 4 },
    Subprocess: { new: (argv: string[]) => {
      lanzados.push(argv)
      return {
        communicate_utf8_async: (entrada: string, _c: unknown, cb: (a: unknown, b: unknown) => void) => { entradas.push(entrada); cb(null, null) },
        communicate_utf8_finish: () => [true, respuesta],
        get_successful: () => !curlFalla,
        get_exit_status: () => curlFalla ? 6 : 0,
      }
    } },
  } },
  "ags": { createState },
  "../almacenamiento/json": { saveJsonAsync: (ruta: string, datos: unknown, _l: string, modo: number, fin: (ok: boolean) => void) => {
    guardados.push([ruta, datos, modo])
    existe = !discoLleno
    fin(!discoLleno)
  } },
})
const vt = await import("../../../../ags/servicios/seguridad/virustotal.ts")

test("una clave con caracteres raros no llega a la configuración de curl", async () => {
  for (const mala of ["", "abc def", 'x"\nurl = "http://malo', "a-b"]) {
    assert.equal(await vt.guardarClave(mala), false, mala)
  }
  assert.equal(lanzados.length, 0)
  assert.notEqual(vt.errorClave.get(), "")
})

test("la clave va por stdin (nunca en los argumentos) y se guarda en 0600", async () => {
  assert.equal(await vt.guardarClave("  Abc123  "), true)
  assert.equal(lanzados.at(-1)!.join(" ").includes("Abc123"), false)
  assert.match(lanzados.at(-1)!.join(" "), /^curl -q .*--proto =https .*https:\/\/www\.virustotal\.com\//)
  assert.match(entradas.at(-1)!, /x-apikey: Abc123"/)
  assert.deepEqual(guardados, [["/falso/config/gigishell/virustotal-creds.json", { api_key: "Abc123" }, 0o600]])
  assert.equal(vt.virustotalActivo.get(), true)
})

test("rechazada, sin red o sin poder escribir: no se da por guardada", async () => {
  const errores = new Set<string>()
  for (const codigo of ["401", "000"]) {
    respuesta = codigo
    assert.equal(await vt.guardarClave("abc"), false, codigo)
    errores.add(vt.errorClave.get())
  }
  curlFalla = true
  assert.equal(await vt.guardarClave("abc"), false, "curl salió con error")
  curlFalla = false
  respuesta = "429" // cuota agotada: la clave es buena
  discoLleno = true
  assert.equal(await vt.guardarClave("abc"), false)
  errores.add(vt.errorClave.get())
  assert.equal(errores.size, 3)
  assert.equal(vt.comprobandoClave.get(), false)
})

test("quitar la clave la apaga, y una puesta o quitada a mano se ve al sincronizar", () => {
  existe = true
  vt.sincronizarVirustotal()
  assert.equal(vt.virustotalActivo.get(), true)
  vt.quitarClave()
  assert.deepEqual([existe, vt.virustotalActivo.get(), vt.errorClave.get()], [false, false, ""])
})
