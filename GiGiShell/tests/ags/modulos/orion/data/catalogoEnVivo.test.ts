// Datos de Orion que se refrescan solos: catálogo de apps, atajos del Lua y el tic de Inicio.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, ficheros, GLib, relojes, simular, vencer } from "../../../servicios/energia/_falsos.ts"

let apps = [{ n: "a", should_show: () => true }, { n: "oculta", should_show: () => false }]
let lecturas = 0, alCambiar: () => void = () => {}
let invalidador: () => void = () => {}
const monitores = new Map<string, () => void>()
const [orionVisible, setVisible] = createState(false)
const [activeSection, setSeccion] = createState("inicio")
let pendientes: (() => void)[] = []
globalThis.setTimeout = ((f: () => void) => (pendientes.push(f), pendientes.length)) as any
globalThis.clearTimeout = ((i: number) => { delete pendientes[i - 1] }) as any
simular({
  "gi://GLib": { default: GLib }, ags: { createState },
  "gi://Gio": { default: {
    AppInfo: { get_all: () => (lecturas++, apps) },
    AppInfoMonitor: { get: () => ({ connect: (s: string, f: () => void) => { if (s === "changed") alCambiar = f } }) },
    FileMonitorFlags: { NONE: 0 },
    file_new_for_path: (r: string) => ({ monitor: () => ({ connect: (s: string, f: () => void) => { if (s === "changed") monitores.set(r, f) } }) }),
  } },
  "./catalogo": { registrarInvalidadorCatalogo: (f: () => void) => { invalidador = f }, invalidarCatalogoApps: () => invalidador() },
  "ags/file": { readFile: (r: string) => { const c = ficheros.get(r); if (c === undefined) throw new Error("no"); return c } },
  "./keybinds.parse": { parseKeybindsFrom: (k: string, v: string) => [{ titulo: k, vars: v }], fmtBinding: () => "" },
  "../state": { orionVisible, activeSection },
})
const info = await import("../../../../../ags/modulos/orion/data/appsInfo.ts")
const teclas = await import("../../../../../ags/modulos/orion/data/keybinds.ts")
const tic = await import("../../../../../ags/modulos/orion/data/ticInicio.ts")

test("el catálogo se cachea y se rehace una sola vez tras una ráfaga de cambios", () => {
  assert.deepEqual(info.getAppInfos().map((a: any) => a.n), ["a"])
  info.getAppInfos()
  assert.equal(lecturas, 1)
  apps = [{ n: "nueva", should_show: () => true }]
  alCambiar(); alCambiar(); alCambiar()
  assert.equal([...relojes.values()].length, 1)
  vencer()
  assert.equal(lecturas, 2)
  assert.deepEqual(info.getAppInfos().map((a: any) => a.n), ["nueva"])
})

test("atajos: sin fichero, vacío; al cambiar se releen tras el rebote", () => {
  assert.deepEqual(teclas.getKeybinds(), [{ titulo: "", vars: "" }])
  const base = "/falso/casa/.config/hypr/gigishell"
  assert.deepEqual([...monitores.keys()], [`${base}/keybinds.lua`, `${base}/variables.lua`])
  ficheros.set(`${base}/keybinds.lua`, "K"); ficheros.set(`${base}/variables.lua`, "V")
  monitores.get(`${base}/keybinds.lua`)!(); monitores.get(`${base}/variables.lua`)!()
  assert.equal(pendientes.filter(Boolean).length, 1)
  pendientes.forEach((f) => f())
  assert.deepEqual(teclas.keybinds.get(), [{ titulo: "K", vars: "V" }])
})

test("el tic solo corre con Inicio a la vista, y uno solo", () => {
  relojes.clear()
  assert.equal(tic.inicioVisible(), false)
  setVisible(true); setSeccion("inicio")
  assert.deepEqual([tic.inicioVisible(), relojes.size], [true, 1])
  const antes = tic.ticInicio.get()
  vencer()
  assert.equal(tic.ticInicio.get(), antes + 1)
  setSeccion("apps")
  assert.equal(relojes.size, 0)
  setSeccion("inicio"); setVisible(false)
  assert.equal(relojes.size, 0)
})
