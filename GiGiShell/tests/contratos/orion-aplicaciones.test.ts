// Las apps REALES instaladas (solo lectura, leídas con gjs como las ve AGS) por el buscador de
// Orion: cada una aparece al escribir su nombre y su `Exec` queda listo para lanzarse. Un formato
// nuevo de `.desktop` o de `Gio.AppInfo` se vería como apps que no salen o que no abren.
import { test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { simular, GLib } from "../ags/servicios/energia/_falsos.ts"

const SONDA = `
import Gio from "gi://Gio"
print(JSON.stringify(Gio.AppInfo.get_all().filter((a) => a.should_show()).map((a) => ({
  id: a.get_id(), nombre: a.get_name(), orden: a.get_commandline(), programa: a.get_executable(),
  descripcion: a.get_description(), fichero: a.get_filename?.() ?? null,
}))))
`

function instaladas(): any[] | null {
  const cache = mkdtempSync(join(tmpdir(), "orion-apps-"))
  try {
    const sonda = join(cache, "sonda.mjs")
    writeFileSync(sonda, SONDA)
    const r = spawnSync("gjs", ["-m", sonda], {
      encoding: "utf8", timeout: 30000, maxBuffer: 1 << 24,
      env: { ...process.env, XDG_CACHE_HOME: cache },
    })
    if (r.error) return null
    assert.equal(r.status, 0, `gjs ya no lee el catálogo de apps (servicios/aplicaciones/catalogoInstaladas.ts): ${r.stderr.slice(-500)}`)
    return JSON.parse(r.stdout.trim().split("\n").at(-1)!)
  } finally {
    rmSync(cache, { recursive: true, force: true })
  }
}

const reales = instaladas()
const salto = !reales ? "falta gjs" : reales.length === 0 ? "sin apps instaladas" : false
const lanzadas: string[] = []

const comoAppInfo = (a: any) => ({
  get_id: () => a.id, get_name: () => a.nombre, get_commandline: () => a.orden,
  get_executable: () => a.programa, get_description: () => a.descripcion, get_icon: () => null,
  get_filename: () => a.fichero,
})

simular({
  "gi://GLib": { default: GLib },
  "../../data/launch": { launchApp: (orden: string) => { lanzadas.push(orden) } },
  "../../../../servicios/aplicaciones/catalogoInstaladas": { getAppInfos: () => (reales ?? []).map(comoAppInfo) },
})

const { appsHandler } = await import("../../ags/modulos/orion/search/handlers/apps.ts")

/** Comillas como las lee una shell: lo que quede abierto rompería el lanzamiento. */
function comillasCerradas(orden: string): boolean {
  let abierta = ""
  for (let i = 0; i < orden.length; i++) {
    const c = orden[i]
    if (c === "\\" && abierta !== "'") i++
    else if (abierta) { if (c === abierta) abierta = "" }
    else if (c === '"' || c === "'") abierta = c
  }
  return abierta === ""
}

test("cada app instalada sale al escribir su nombre y se lanza con una orden limpia", { skip: salto }, () => {
  const fallos: string[] = []
  const veces = new Map<string, number>()
  for (const a of reales!) veces.set(a.nombre.toLowerCase(), (veces.get(a.nombre.toLowerCase()) ?? 0) + 1)

  for (const a of reales!) {
    const filas = appsHandler.match(a.nombre, "inicio").filas!
    const resultados = filas.map((f) => f.crear())
    const suya = resultados.find((r) => r.id === (a.id ?? a.nombre))
    if (!suya) {
      if (veces.get(a.nombre.toLowerCase())! < filas.length) fallos.push(`${a.id}: no sale al escribir su nombre`)
      continue
    }
    lanzadas.length = 0
    suya.action()
    if (!a.orden) continue // Activación por D-Bus: sin `Exec` no hay orden que lanzar.
    const [orden] = lanzadas
    if (!orden) fallos.push(`${a.id}: pulsarla no lanza nada`)
    else if (/%[a-zA-Z%]/.test(orden)) fallos.push(`${a.id}: queda un código de campo en «${orden}»`)
    else if (/["']%[a-zA-Z]["']/.test(a.orden)) fallos.push(`${a.id}: código entre comillas, deja un argumento vacío`)
    else if (!comillasCerradas(orden)) fallos.push(`${a.id}: comillas sin cerrar en «${orden}»`)
  }
  assert.deepEqual(fallos, [], "Rompería: search/handlers/apps.ts, AppsSection.tsx, data/ejecutables.modelo.ts")
})
