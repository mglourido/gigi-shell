// arrancar.sh y ananicy/gjs: el nombre con el que Ananicy reconoce al panel.
import { after, test } from "node:test"
import assert from "node:assert/strict"
import { chmodSync, copyFileSync, mkdirSync, rmSync, symlinkSync } from "node:fs"
import { join } from "node:path"
import { consola } from "./_consola.ts"

const SCRIPT = "ags/scripts/arrancar.sh"
const c = consola("arrancar.sh", [])
after(() => c.borrar())

const REGLA = "/etc/ananicy.d/gigishell-ags.rules"
assert.ok(c.leer(SCRIPT).includes(REGLA))
c.escribir(SCRIPT, c.leer(SCRIPT).replace(REGLA, join(c.casa, "regla")))
const carpeta = join(c.casa, ".config/ags/scripts/ananicy")
mkdirSync(carpeta, { recursive: true })
copyFileSync(new URL("../../../ags/scripts/ananicy/gjs", import.meta.url), join(carpeta, "gjs"))
chmodSync(join(carpeta, "gjs"), 0o755)
// `ags` busca gjs por el PATH. Con bash en su lugar, `$0` es el argv[0] que vería Ananicy.
symlinkSync(c.bash, join(c.casa, "bin/gjs"))
c.falso("ags", `gjs -c 'printf "%s\\n" "$0" "$PATH"'`)

const arrancar = (eleccion: string | null, regla = true) => {
  if (eleccion === null) rmSync(join(c.casa, "config/gigishell/ananicy-ags"), { force: true })
  else c.escribir("config/gigishell/ananicy-ags", `${eleccion}\n`)
  if (regla) c.escribir("regla", "{}")
  else rmSync(join(c.casa, "regla"), { force: true })
  const r = c.ejecutar()
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(c.ordenes(), [["ags", "run", `${c.casa}/.config/ags/`]])
  return r.stdout.trim().split("\n")
}
const PATH = join(c.casa, "bin")

test("con «sí» y la regla instalada el panel se llama gigishell-ags y recupera su PATH", () => {
  assert.deepEqual(arrancar("si"), ["gigishell-ags", PATH])
})

test("con «no», sin elección o sin regla arranca como siempre", () => {
  assert.deepEqual(arrancar("no"), ["gjs", PATH])
  assert.deepEqual(arrancar(null), ["gjs", PATH])
  assert.deepEqual(arrancar("si", false), ["gjs", PATH])
})
