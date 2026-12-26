// El punto del escritorio ancla en la barra: lo escribe Hyprland (ancla-escritorio.lua) y lo lee
// AGS. Aquí el Lua real escribe el fichero y el intérprete real lo entiende.
import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RAIZ, simular } from "../energia/_falsos.ts"

let fuente: { ruta: string; vacio: number; interpretar: (c: string) => number }
simular({
  "gi://GLib": { default: { get_user_runtime_dir: () => "/falso/run" } },
  "../sistema/fuenteArchivoJson": { crearFuenteArchivoJson: (o: typeof fuente) => { fuente = o; return { get: () => o.vacio } } },
})
await import("../../../../ags/servicios/escritorios/ancla.ts")

const sinLua = spawnSync("lua", ["-v"]).status !== 0

test("lo que escribe el atajo de anclar es lo que pinta la barra", { skip: sinLua }, (t) => {
  const run = mkdtempSync(join(tmpdir(), "ancla-"))
  t.after(() => rmSync(run, { recursive: true, force: true }))
  const escrito = execFileSync("lua", ["-e", `
    local T = dofile("${RAIZ}tests/hypr/gigishell/_hl.lua")
    local m = T.nuevo()
    local getenv = os.getenv
    os.getenv = function(k) if k == "XDG_RUNTIME_DIR" then return "${run}" end return getenv(k) end
    m.cargar("ancla-escritorio")
    local function leer() local f = io.open("${run}/gigishell-ancla-escritorio"); io.write(f:read("a")); f:close() end
    m.activo = 7
    GiGiShell.anclar_escritorio(); leer(); io.write("---")
    GiGiShell.anclar_escritorio(); leer()
    T.fin()
  `], { encoding: "utf8" })
  const [anclado, desanclado] = escrito.split("---")
  assert.equal(fuente.ruta, "/falso/run/gigishell-ancla-escritorio")
  assert.equal(fuente.interpretar(anclado), 7)
  assert.equal(fuente.interpretar(desanclado), 0)
  for (const roto of ["", "a 3", "-2 0"]) assert.equal(fuente.interpretar(roto), 0, roto)
})
