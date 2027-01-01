import { after, test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { GLib, RAIZ, createState, ejecutados, execAsync, ficheros, simular } from "../energia/_falsos.ts"

const RUTA = "/falso/config/gigishell/devices.json"
ficheros.set(RUTA, JSON.stringify({
  kbLayout: " us ", kbVariant: "nodeadkeys", repeatRate: 999, repeatDelay: "x", sensitivity: -7,
  temaCursor: "../malo", warpCambioMonitor: 1, accelProfile: "rara", tapToClick: "false",
  tapToClick: "false",
}))
simular({
  "gi://GLib": { default: { ...GLib, get_user_data_dir: () => "/falso/datos", get_system_data_dirs: () => [], getenv: () => null } },
  "ags": { createState }, "ags/process": { execAsync },
})
const s = await import("../../../../ags/servicios/dispositivos/service.ts")
const ultimoEval = () => ejecutados.filter((a) => a[1] === "eval").at(-1)?.[2]

test("un devices.json editado a mano se acota antes de usarlo", () => {
  const d = s.deviceSettings.get()
  assert.deepEqual(
    [d.kbLayout, d.kbVariant, d.repeatRate, d.repeatDelay, d.sensitivity, d.temaCursor, d.warpCambioMonitor, d.accelProfile],
    ["us", "", 100, 600, -1, "", 0, "adaptive"],
  )
  assert.equal(d.tapToClick, true, "un literal de otro tipo no llega a Hyprland")
  assert.equal(d.tapToClick, true, "un literal JSON de otro tipo no llega a Hyprland")
})

test("cambiar la distribución descarta una variante que no existe y la manda junto a ella", () => {
  s.updateDeviceSettings({ kbVariant: "colemak" })
  s.updateDeviceSettings({ kbLayout: "es" })
  assert.equal(ultimoEval(), `hl.config({ input = { kb_layout = "es", kb_variant = "" } })`)
  assert.equal(JSON.parse(ficheros.get(RUTA)!).kbVariant, "")
})

test("sin cambios no se escribe ni se ejecuta; las comillas no rompen el Lua", () => {
  const n = ejecutados.length
  s.updateDeviceSettings({ kbLayout: "es" })
  assert.equal(ejecutados.length, n)
  s.updateDeviceSettings({ kbLayout: `a"b\\` })
  assert.match(ultimoEval()!, /kb_layout = "a\\"b\\\\"/)
})

// La misma preferencia llega a Hyprland por dos caminos: en caliente (`hyprctl eval`) y al
// arrancar (hypr/gigishell/dispositivos.lua leyendo el JSON). Deben nombrar y valer lo mismo.
const lua = (() => { try { execFileSync("lua", ["-v"]); return true } catch { return false } })()
const dir = mkdtempSync(join(tmpdir(), "disp-"))
after(() => rmSync(dir, { recursive: true, force: true }))

test("contrato con dispositivos.lua: mismas opciones y mismos valores", { skip: !lua && "sin lua" }, () => {
  const cambios = {
    kbLayout: "latam", kbVariant: "colemak", repeatRate: 40, repeatDelay: 300, numlock: false, followMouse: 2,
    sensitivity: 0.5, accelProfile: "flat", forceNoAccel: true, leftHanded: true, mouseNaturalScroll: true,
    mouseScrollFactor: 2, touchpadNaturalScroll: false, touchpadScrollFactor: 1.5, tapToClick: false, warpCambioMonitor: 2,
    tapButtonMap: "lmr", disableWhileTyping: false, clickfinger: true, middleEmulation: true, dragLock: true,
  } as const
  s.updateDeviceSettings(cambios)
  const enCaliente = ultimoEval()!
  const json = Object.entries(JSON.parse(ficheros.get(RUTA)!))
    .map(([k, v]) => `[${JSON.stringify(k)}]=${JSON.stringify(v)}`).join(",")
  writeFileSync(join(dir, "prueba.lua"), `
local visto
hl = { env = function() end, config = function(t) visto = t end }
package.preload["gigishell.util"] = function() return { HOGAR = "", CONFIG_USUARIO = "", leer_json = function() return {${json}} end } end
local function plano(t, p, out)
  for k, v in pairs(t) do
    if type(v) == "table" then plano(v, p .. k .. ".", out)
    else out[#out + 1] = p .. k .. "=" .. (type(v) == "number" and string.format("%.3f", v) or tostring(v)) end
  end
  table.sort(out)
  return out
end
dofile(${JSON.stringify(join(RAIZ, "hypr/gigishell/dispositivos.lua"))})
local arranque = plano(visto, "", {})
${enCaliente}
local caliente = plano(visto, "", {})
assert(table.concat(arranque, "\\n") == table.concat(caliente, "\\n"),
  "\\narranque:\\n" .. table.concat(arranque, "\\n") .. "\\nen caliente:\\n" .. table.concat(caliente, "\\n"))
`)
  assert.equal(execFileSync("lua", [join(dir, "prueba.lua")], { encoding: "utf8" }), "")
})

test("restablecer deja el fichero completo antes de recargar", () => {
  s.resetDeviceSettings()
  assert.deepEqual(JSON.parse(ficheros.get(RUTA)!), s.DEFAULT_DEVICE_SETTINGS)
  assert.deepEqual(ejecutados.at(-1), ["hyprctl", "reload"])
})

test("una variante solo vale para su distribución; sin lista conocida no se descarta", () => {
  assert.equal(s.varianteValida("es", ""), true)
  assert.equal(s.varianteValida("es", "colemak"), false)
  assert.equal(s.varianteValida("distribucion-rara", "x"), true)
})

test("un lote de cambios afecta al cursor y a la entrada y conserva claves futuras", () => {
  const existente = JSON.parse(ficheros.get(RUTA)!)
  ficheros.set(RUTA, JSON.stringify({ ...existente, opcionPosterior: { activa: true } }))
  const llamadas = ejecutados.length
  s.updateDeviceSettings({ warpCambioMonitor: 2, sensitivity: 0.2 })
  assert.equal(ejecutados.length, llamadas + 1)
  assert.equal(ultimoEval(), "hl.config({ input = { sensitivity = 0.2 }, cursor = { warp_on_monitor_change = 2 } })")
  s.resetDeviceSettings()
  assert.deepEqual(JSON.parse(ficheros.get(RUTA)!), { ...s.DEFAULT_DEVICE_SETTINGS, opcionPosterior: { activa: true } })
})
