// Ajustes habla con `perfil.py` de verdad (HOME temporal): las órdenes, el JSON de `estado` y las
// marcas de error son un contrato entre TypeScript y Python que ninguno de los dos comprueba solo.
import { test } from "node:test"
import assert from "node:assert/strict"
import { execFile, execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { simular, createState, turno } from "../energia/_falsos.ts"

const RAIZ = fileURLToPath(new URL("../../../..", import.meta.url)).replace(/\/$/, "")
const casa = mkdtempSync(join(tmpdir(), "perfil-"))
process.on("exit", () => rmSync(casa, { recursive: true, force: true }))
const env = {
  PATH: process.env.PATH ?? "", HOME: casa, PYTHONDONTWRITEBYTECODE: "1",
  XDG_CACHE_HOME: join(casa, "cache"), XDG_DATA_HOME: join(casa, "datos"), XDG_CONFIG_HOME: join(casa, "config"),
}
const fondos = ["uno.png", "dos con espacios ñ.png"].map((n) => join(casa, n))
fondos.forEach((f, i) => writeFileSync(f, "x".repeat(i + 1)))

const [seccion] = createState("wallpapers")
const [viendo] = createState(true)
simular({
  "ags": { createState },
  "ags/process": {
    execAsync: (argv: string[]) => new Promise((dar, fallar) =>
      execFile(argv[0], argv.slice(1), { env }, (e, out, err) => (e ? fallar(err.trim()) : dar(out)))),
  },
  "gi://GLib": { default: { find_program_in_path: (p: string) => p } },
  "../../utilidades/rutas": { RAIZ_REPO: RAIZ },
  "../../modulos/orion/data/wallpaperConfig": { listWallpapers: () => fondos },
  "../../estado/shell": { seccionAjustes: seccion, settingsPanelVisible: viendo },
})
const p = await import("../../../../ags/servicios/fondos/perfilTransicion.ts")

const hayPython = (() => { try { execFileSync("python3", ["-c", ""]); return true } catch { return false } })()
const skip = hayPython ? false : "falta python3"
const reposo = async () => { while (p.trabajoPerfil.get()) await turno() }
const ver = () => p.estadoPerfil.get()!.fondos.map((f) => [f.estado, f.usar])

test("estado, excluir, volver a usar y borrar la caché", { skip }, async () => {
  await p.refrescarPerfil()
  const e = p.estadoPerfil.get()!
  assert.deepEqual(e.fondos.map((f) => f.ruta), fondos)
  assert.deepEqual(ver(), [["pendiente", true], ["pendiente", true]])
  assert.equal(e.instalado, false)
  for (const campo of ["cacheBytes", "limiteBytes", "ramDisponible", "ramNecesaria"] as const) {
    assert.equal(typeof e[campo], "number", campo)
  }

  await p.usarPerfil(fondos[1], false)
  assert.deepEqual(ver(), [["pendiente", true], ["pendiente", false]])
  assert.match(readFileSync(join(casa, "config/gigishell/fondos-sin-perfil.txt"), "utf8"), /espacios ñ\.png/)
  await p.usarPerfil(fondos[1], true)

  // Lo que `preparar` habría dejado: la clave la pone el propio script.
  const clave = execFileSync("python3", ["-c",
    "import sys; sys.path.insert(0, sys.argv[1]); import perfil; print(perfil.clave(sys.argv[2]))",
    join(RAIZ, "transicion-fondo"), fondos[0]], { env, encoding: "utf8" }).trim()
  const cache = join(casa, "cache/gigishell/transicion-perfil")
  mkdirSync(cache, { recursive: true })
  const dejar = () => writeFileSync(join(cache, `${clave}.json`), JSON.stringify({ img: fondos[0], ok: false }))
  dejar()
  await p.refrescarPerfil()
  assert.deepEqual(ver()[0], ["contagio", true])
  await p.olvidarFondo(fondos[0])
  assert.deepEqual(ver()[0], ["pendiente", true])
  dejar()
  await p.vaciarCachePerfil()
  assert.deepEqual(ver()[0], ["pendiente", true])
  assert.equal(existsSync(cache), false)
})

test("preparar sin el modelo llega como «sinModelo» y desinstalar limpia lo descargado", { skip }, async () => {
  p.encolarFondos([...fondos])
  await reposo()
  assert.equal(p.avisoPerfil.get(), "sinModelo")
  assert.deepEqual(p.colaPerfil.get(), [])

  const datos = join(casa, "datos/gigishell/perfil")
  mkdirSync(datos, { recursive: true })
  writeFileSync(join(datos, "resto"), "x")
  await p.desinstalarPerfil()
  assert.equal(existsSync(datos), false)
  assert.equal(p.avisoPerfil.get(), "")
})
