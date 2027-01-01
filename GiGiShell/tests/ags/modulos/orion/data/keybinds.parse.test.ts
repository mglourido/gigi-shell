// La sección «Atajos» de Orion lee CÓDIGO Lua: una forma nueva en keybinds.lua no da error, el
// atajo simplemente desaparece. La última prueba lo caza comparando lo que ve el parser con lo que
// registra el propio keybinds.lua al ejecutarlo con un `hl` falso.
import { test } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { parseKeybindsFrom, fmtBinding } from "../../../../../ags/servicios/escritorios/keybinds.parse.ts"

const VARIABLES = `return {
  mainMod = "SUPER",
  terminal = "kitty",
  ruta = "~/Capturas/",
}`

const LUA = `local mod = vars.mainMod
local function bind(keys, dsp, opts)
  usados[keys] = true
  return hl.bind(keys, dsp, opts)
end

--------------------------------------------------------------------- ventanas
bind(mod .. " + SHIFT + F", hl.dsp.window.fullscreen())
bind(mod .. " + W", hl.dsp.window.fullscreen({ mode = "maximized" }))
bind(mod .. " + Q", hl.dsp.exec_cmd("~/x/abrir-terminal.sh || " .. vars.terminal))
bind(mod .. " + Z", hl.dsp.exec_cmd(util.script_hypr("captura-pantalla.sh") .. " region "
  .. vars.ruta))

bind(mod .. " + SHIFT + P", hl.dsp.exec_cmd(util.script_hypr("grabar-pantalla.sh") .. " region"))

-- movimiento

for _, d in ipairs({ "left", "right" }) do
  bind(mod .. " + " .. d, hl.dsp.focus({ direction = d }))
end

for i = 1, 10 do
  local tecla = tostring(i % 10) -- la 0 es el 10
  bind(mod .. " + " .. tecla, hl.dsp.focus({ workspace = i }))
end

-- Este párrafo explica algo largo y no es un título de sección,
-- porque ocupa dos líneas.
bind("XF86AudioMute",
  hl.dsp.exec_cmd("wpctl set-mute @DEFAULT_AUDIO_SINK@ toggle; (ags request volume-osd)"),
  { locked = true })
bind(mod .. " + mouse:272", hl.dsp.window.drag())
bind(mod .. " + mouse:272", function()
  if GiGiShell.enganche then GiGiShell.enganche() end
end, { release = true })
hl.bind(mod .. " + N", hl.dsp.global("otra:cosa"))
`

const grupos = parseKeybindsFrom(LUA, VARIABLES)
const planos = grupos.flatMap(g => g.binds.map(b => [g.name, b.binding, b.description]))

test("concatenaciones, llamadas en varias líneas, grupos y combinaciones repetidas", () => {
  assert.deepEqual(planos.filter(([, b]) => !/^Super\+\d$/.test(b)), [
    ["Ventanas", "Super+Shift+F", "Pantalla completa"],
    ["Ventanas", "Super+W", "Maximizar ventana"],
    ["Ventanas", "Super+Q", "Abrir terminal"],
    ["Ventanas", "Super+Z", "Captura de región"],
    ["Ventanas", "Super+Shift+P", "Grabar región de pantalla"],
    ["Movimiento", "Super+←", "Mover foco ←"],
    ["Movimiento", "Super+→", "Mover foco →"],
    ["Movimiento", "Mute", "Silenciar/activar audio"],
    ["Movimiento", "Super+Click izq", "Mover ventana (arrastrar)"],
  ])
})

test("los bucles se despliegan y la tecla 0 es el workspace 10", () => {
  const ws = planos.filter(([, b]) => /^Super\+\d$/.test(b))
  assert.equal(ws.length, 10)
  assert.deepEqual(ws[0].slice(1), ["Super+1", "Ir al workspace 1"])
  assert.deepEqual(ws[9].slice(1), ["Super+0", "Ir al workspace 10"])
})

test("entrada rota o vacía no lanza", () => {
  assert.deepEqual(parseKeybindsFrom("", ""), [])
  assert.deepEqual(parseKeybindsFrom('bind(mod .. " + A", hl.dsp.exec_cmd("x"', ""), [])
  assert.equal(fmtBinding("SUPER  SHIFT", "SPACE"), "Super+Shift+Espacio")
})

const real = (ruta: string) => fileURLToPath(new URL(`../../../../../hypr/${ruta}`, import.meta.url))

// Ejecuta keybinds.lua y escribe las combinaciones que pasan por su envoltorio `bind()`.
const VOLCAR = `
local raiz = arg[1]
local function comodin()
  return setmetatable({}, { __index = function() return comodin() end, __call = function() return comodin() end })
end
hl, GiGiShell = comodin(), {}
package.preload["gigishell.util"] = function() return { HOGAR = "/falso", CONFIG_USUARIO = "/falso/.config",
  leer_json = function() end, script_hypr = function(n) return n end, en_xdg = function(r) return r end } end
package.preload["gigishell.ventanas"] = function() return {} end
package.preload["gigishell.variables"] = function() return dofile(raiz .. "/variables.lua") end
for combo in pairs(dofile(raiz .. "/keybinds.lua").usados) do print(combo) end
`

const sinLua = spawnSync("lua", ["-v"]).status !== 0

test("el parser ve EXACTAMENTE los atajos que registra el keybinds.lua del repo", { skip: sinLua && "sin lua" }, () => {
  const r = spawnSync("lua", ["-", real("gigishell")], { input: VOLCAR, encoding: "utf8" })
  assert.equal(r.status, 0, r.stderr)
  // Misma forma para los dos lados: nombres visibles, sin distinguir caja ni orden de modificadores.
  const canon = (mods: string[], tecla: string) =>
    [...mods.map(m => m.toUpperCase()).sort(), tecla.toUpperCase()].join("+")
  const delLua = r.stdout.trim().split("\n").map(linea => {
    const corte = linea.lastIndexOf("+")
    const partes = fmtBinding(linea.slice(0, corte), linea.slice(corte + 1)).split("+")
    return canon(partes.slice(0, -1), partes.at(-1)!)
  })
  const delParser = parseKeybindsFrom(
    readFileSync(real("gigishell/keybinds.lua"), "utf8"),
    readFileSync(real("gigishell/variables.lua"), "utf8"),
  ).flatMap(g => g.binds).map(b => {
    const partes = b.binding.split("+")
    return canon(partes.slice(0, -1), partes.at(-1)!)
  })
  // Las teclas con espacios ("switch:on:Lid Switch") las trocea el `normalizar` de Lua.
  const sinTapa = (l: string[]) => l.filter(k => !/SWITCH/.test(k)).sort()
  assert.ok(delLua.length > 40)
  assert.deepEqual(sinTapa(delParser), sinTapa(delLua))
})
