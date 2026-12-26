// Los JSON de usuario: lo ilegible va a copias de seguridad, se avisa y queda uno vacío en su
// sitio. Ficheros de verdad en un directorio temporal.
import { after, beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ejecutados, execAsync, relojes, simular, vencer } from "../servicios/energia/_falsos.ts"

const dir = mkdtempSync(join(tmpdir(), "roto-"))
after(() => rmSync(dir, { recursive: true, force: true }))
let config = dir
const copias = () => join(config, "gigishell", "copias-de-seguridad")

simular({
  "gi://GLib": { default: {
    PRIORITY_DEFAULT: 0, FileTest: { EXISTS: 0 },
    get_user_config_dir: () => config,
    file_test: (r: string) => existsSync(r),
    file_get_contents: (r: string) => [true, new Uint8Array(readFileSync(r))],
    file_set_contents: (r: string, t: string | Uint8Array) => (writeFileSync(r, t), true),
    mkdir_with_parents: (r: string) => { try { mkdirSync(r, { recursive: true }); return 0 } catch { return -1 } },
    timeout_add: (_p: number, _ms: number, fn: () => unknown) => (relojes.set(relojes.size + 1, fn), relojes.size),
  } },
  "ags/process": { execAsync },
})
const { leerObjetoOApartar, avisarSinGuardar } = await import("../../../ags/utilidades/apartarRoto.ts")

const con = (nombre: string, texto: string | Buffer) => { const r = join(dir, nombre); writeFileSync(r, texto); return r }
/** Los avisos esperan a que el demonio de notificaciones esté en marcha. */
const avisos = () => { vencer(); return ejecutados.splice(0).map((a) => a.join(" ")) }
beforeEach(() => { config = dir; rmSync(copias(), { recursive: true, force: true }); avisos() })

test("un objeto válido se devuelve tal cual, sin copias ni avisos", () => {
  const r = con("bien.json", '{"a":1}')
  assert.deepEqual(leerObjetoOApartar(r), { a: 1 })
  assert.equal(existsSync(copias()), false)
  assert.deepEqual(avisos(), [])
})

test("lo ilegible o de otra forma se aparta byte a byte, deja {} en su sitio y avisa", () => {
  const casos: [string, Buffer][] = [["coma.json", Buffer.from('{"a":1,}')], ["lista.json", Buffer.from("[1]")],
    ["nulo.json", Buffer.from("null")], ["basura.json", Buffer.from([0xff, 0x00, 0x7b])]]
  for (const [nombre, bytes] of casos) {
    const r = con(nombre, bytes)
    assert.deepEqual(leerObjetoOApartar(r), {}, nombre)
    assert.equal(readFileSync(r, "utf8"), "{}\n", nombre)
    const [copia, ...otras] = readdirSync(copias()).filter((f) => f.startsWith(`${nombre}.`))
    assert.deepEqual(otras, [], nombre)
    assert.deepEqual(readFileSync(join(copias(), copia)), bytes, nombre)
    const [aviso] = avisos()
    assert.ok(aviso.includes("x-gigishell-event:configuracion.ilegible") && aviso.includes(nombre) && aviso.includes(copia), aviso)
  }
})

test("un fichero ausente o vacío no genera copia ni aviso", () => {
  for (const r of [join(dir, "no-esta.json"), con("vacio.json", "  \n")]) {
    assert.deepEqual(leerObjetoOApartar(r), {})
    assert.equal(existsSync(copias()), false, r)
  }
  assert.deepEqual(avisos(), [])
})

test("si no se puede copiar, el original no se toca y se dice que no se escriba", () => {
  config = join(dir, "es-un-fichero")
  writeFileSync(config, "")
  const r = con("sin-copia.json", "{a medias")
  assert.equal(leerObjetoOApartar(r), null)
  assert.equal(readFileSync(r, "utf8"), "{a medias")
  assert.ok(avisos()[0].includes("x-gigishell-event:configuracion.sin-guardar"))
})

test("avisarSinGuardar nombra el fichero y las claves", () => {
  avisarSinGuardar("/x/preferences.json", ["trayBar", "orion"])
  const [aviso] = avisos()
  assert.ok(aviso.includes("preferences.json") && aviso.includes("trayBar, orion"), aviso)
})
