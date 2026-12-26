// Humo: el shell entero se sigue empaquetando con el `ags` instalado. Una actualización de ags, gnim o
// del compilador que rompa un import deja el escritorio sin interfaz; esto lo dice antes de reiniciar.
// El CSS (sass y GTK) lo comprueba tests/contratos/config-propios.test.py.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { sinAgs } from "./_tsx.ts"
import { RAIZ } from "./servicios/energia/_falsos.ts"

test("`ags bundle ags/app.ts` termina y produce el ejecutable de gjs", { skip: sinAgs }, () => {
  const tmp = mkdtempSync(join(tmpdir(), "bundle-"))
  try {
    const salida = join(tmp, "gigishell")
    const r = spawnSync("ags", ["bundle", join(RAIZ, "ags/app.ts"), salida], {
      env: { PATH: process.env.PATH, HOME: tmp, XDG_RUNTIME_DIR: tmp }, cwd: tmp,
      encoding: "utf8", timeout: 60_000,
    })
    assert.equal(r.status, 0, `${r.stderr}${r.stdout}`.slice(-2000))
    const bruto = readFileSync(salida, "utf8")
    assert.match(bruto, /gjs -m /)
    const base64 = bruto.match(/base64 --decode > \$file\n([\s\S]*?)\nEOF\n/)?.[1]
    const js = base64 ? Buffer.from(base64, "base64").toString("utf8") : bruto
    // Todo lo del repo y de ags va dentro: fuera solo quedan las librerías que sirve gjs.
    const fuera = [...js.matchAll(/^import\b[^"\n]*?"([^"]+)";/gm)].map((m) => m[1])
    assert.ok(fuera.length > 0)
    assert.deepEqual(fuera.filter((e) => !/^(gi:\/\/|resource:\/\/)|^(system|cairo|console|gettext|format)$/.test(e)), [])
    assert.deepEqual(readdirSync(tmp).sort(), ["gigishell"], "no deja nada más al empaquetar")
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})
