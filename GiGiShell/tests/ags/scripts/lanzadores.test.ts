// abrir-en-terminal.sh y compilar-css.sh.
import { after, test } from "node:test"
import assert from "node:assert/strict"
import { utimesSync } from "node:fs"
import { join } from "node:path"
import { consola } from "./_consola.ts"

const terminal = consola("abrir-en-terminal.sh", [])
terminal.falso("term")
const css = consola("compilar-css.sh", ["dirname", "readlink", "rm", "find", "mkdir", "mktemp", "mv"])
after(() => { terminal.borrar(); css.borrar() })

test("abre la terminal con la orden y espera Enter, salvo que ella misma se mantenga abierta", () => {
  assert.equal(terminal.ejecutar(["ls 'a b'", "-e", "", "term", "--clase"]).status, 0)
  assert.deepEqual(terminal.ordenes(), [["term", "--clase", "-e", "sh", "-lc", "ls 'a b'; printf '\\nPulsa Enter para cerrar…'; read _"]])
  terminal.ejecutar(["top", "-e", "--hold", "term"])
  assert.deepEqual(terminal.ordenes(), [["term", "--hold", "-e", "sh", "-lc", "top"]])
  assert.equal(terminal.ejecutar(["top", "-e", ""]).status, 127)
})

const SASS = `for a; do salida="$a"; done; echo nuevo > "$salida"; echo mapa > "$salida.map"`
const SALIDA = "cache/gigishell/out.css"

test("compila a la caché y no repite si ningún .scss es más nuevo", () => {
  css.falso("sass", SASS); css.falso("notify-send")
  css.escribir("ags/estilos/style.scss", "a{}")
  css.escribir("ags/estilos/out.css", "resto antiguo")
  assert.equal(css.ejecutar().status, 0)
  assert.deepEqual([css.leer(SALIDA), css.leer(`${SALIDA}.map`), css.existe("ags/estilos/out.css")], ["nuevo\n", "mapa\n", false])
  const [, ...args] = css.ordenes()[0]
  assert.deepEqual(args.slice(0, 3), ["--no-charset", "--source-map-urls=absolute", join(css.casa, "ags/estilos/style.scss")])

  const pasado = new Date(Date.now() - 60_000)
  utimesSync(join(css.casa, "ags/estilos/style.scss"), pasado, pasado)
  css.ejecutar()
  assert.deepEqual(css.ordenes(), [])
  css.ejecutar(["--forzar"])
  assert.equal(css.ordenes().length, 1)
  const futuro = new Date(Date.now() + 60_000)
  utimesSync(join(css.casa, "ags/estilos/style.scss"), futuro, futuro)
  css.ejecutar()
  assert.equal(css.ordenes().length, 1)
})

test("si sass falla se conserva el CSS anterior y se avisa, sin restos", () => {
  css.falso("sass", `echo "Error: falta llave" >&2; exit 65`)
  const r = css.ejecutar(["--forzar"])
  assert.equal(r.status, 1)
  assert.equal(css.leer(SALIDA), "nuevo\n")
  assert.match(css.ordenes().find((o) => o[0] === "notify-send")!.at(-1)!, /falta llave/)
  css.quitar("sass")
  const sin = css.ejecutar(["--forzar"])
  assert.deepEqual([sin.status, css.leer(SALIDA)], [1, "nuevo\n"])
  assert.match(sin.stderr, /sass/)
})
