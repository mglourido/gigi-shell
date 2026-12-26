// Modos de monitor: una frecuencia que el panel no tiene deja la pantalla en negro, y la spec en
// vivo (hyprctl eval) tiene que coincidir con la que arma hypr/gigishell/pantalla.lua al recargar.
import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  bestRefreshFor, buildMonitorSpecLua, computeRelativePosition, matchScalePreset, modoMasCercanoAHz,
  luaString, modeToHyprctl, monitorNeedsUpdate, nativeResolution, parseAvailableModes, refreshOptions,
  resolutionOptions, type MonitorPref,
} from "../../../../ags/servicios/pantalla/modes.ts"

const MODOS = [
  "2560x1440@59.95Hz", "2560x1440@239.97Hz", "2560x1440@144.00Hz",
  "1920x1080@240.00Hz", "1920x1080@120.00Hz", "1920x1080@119.88Hz", "1920x1080@24.00Hz",
  "1600x1200@60.00Hz",
]

test("availableModes se agrupa por resolución, ordenado y sin Hz repetidos; lo ilegible se ignora", () => {
  const { resolutions } = parseAvailableModes([...MODOS, "preferred", "800x600@Hz", ""])
  assert.deepEqual(resolutions.map((r) => r.key), ["2560x1440", "1920x1080", "1600x1200"])
  assert.deepEqual(resolutions[0].refreshRates.map((r) => r.hz), [240, 144, 60])
  assert.deepEqual(resolutions[1].refreshRates.map((r) => r.raw), ["240.00", "120.00", "24.00"])
})

test("las frecuencias ofrecidas son las de esa resolución; una fabricada cae a la lista entera", () => {
  assert.deepEqual(refreshOptions(MODOS, { w: 2560, h: 1440 }).map((o) => o.raw), ["239.97", "144.00", "59.95"])
  assert.deepEqual(refreshOptions(MODOS, { w: 1280, h: 720 }).map((o) => o.hz), [240, 144, 120, 60, 24])
})

test("al cambiar de resolución se conservan los Hz, se baja si no existen y se sube solo sin remedio", () => {
  assert.equal(bestRefreshFor(MODOS, { w: 2560, h: 1440 }, 240), "239.97")
  assert.equal(bestRefreshFor(MODOS, { w: 1600, h: 1200 }, 240), "60.00")
  assert.equal(bestRefreshFor(MODOS, { w: 2560, h: 1440 }, 165), "144.00")
  assert.equal(bestRefreshFor(MODOS, { w: 1600, h: 1200 }, 30), "60.00")
  assert.equal(bestRefreshFor(MODOS, { w: 1280, h: 720 }, 60), null)
})

test("el modo del ahorro es el más cercano y, en empate, el que gasta menos", () => {
  assert.equal(modoMasCercanoAHz(MODOS, 2560, 1440, 60), "2560x1440@59.95Hz")
  assert.equal(modoMasCercanoAHz(MODOS, 1920, 1080, 72), "1920x1080@24.00Hz")
  assert.equal(modoMasCercanoAHz(MODOS, 640, 480, 60), null)
  assert.equal(modoMasCercanoAHz([], 2560, 1440, 60), null)
})

test("la lista de resoluciones marca la nativa y no ofrece nada mayor", () => {
  const opciones = resolutionOptions(MODOS)
  assert.deepEqual(opciones.filter((o) => o.native).map((o) => o.key), ["2560x1440"])
  assert.ok(opciones.every((o) => o.w * o.h <= 2560 * 1440))
  assert.equal(new Set(opciones.map((o) => o.key)).size, opciones.length)
  assert.ok(resolutionOptions([]).length > 0, "sin modos sigue habiendo algo que elegir")
})

test("la posición relativa usa píxeles lógicos", () => {
  const ref = { x: 0, y: 0, width: 2560, height: 1440, scale: 1.25 }
  const otro = { width: 1920, height: 1080, scale: 1 }
  assert.deepEqual((["right", "left", "down", "up"] as const).map((l) => computeRelativePosition(ref, otro, l)),
    ["2048x0", "-1920x0", "0x1152", "0x-1080"])
})

test("la escala se ajusta al preajuste más cercano", () => {
  assert.equal(matchScalePreset(1.33333), 1.33)
  assert.equal(matchScalePreset(3), 2)
})

// Forma de `hyprctl monitors -j` (Hyprland 0.57): no trae `bitdepth` ni `cm`.
const vivo = {
  width: 2560, height: 1440, refreshRate: 239.97, scale: 1.25, disabled: false, mirrorOf: "none",
  transform: 0, currentFormat: "XRGB2101010", colorManagementPreset: "hdr",
}
const pref: MonitorPref = {
  mode: "2560x1440@239.97Hz", scale: 1.25, enabled: true, mirrorOf: "none", transform: 0, bitdepth: 10, cm: "hdr",
}

test("un monitor que ya cumple la preferencia no se vuelve a configurar al arrancar", () => {
  assert.equal(monitorNeedsUpdate(vivo, pref), false)
  // «auto» lo resuelve el compositor a srgb o wide: no es una diferencia.
  assert.equal(monitorNeedsUpdate({ ...vivo, colorManagementPreset: "wide" }, { ...pref, cm: "auto" }), false)
  assert.equal(monitorNeedsUpdate(vivo, {}), false)
})

test("cualquier diferencia real sí se reaplica", () => {
  for (const cambio of [
    { width: 1920 }, { refreshRate: 60 }, { scale: 1 }, { disabled: true }, { mirrorOf: "1" },
    { transform: 1 }, { currentFormat: "XRGB8888" }, { colorManagementPreset: "srgb" },
  ]) assert.equal(monitorNeedsUpdate({ ...vivo, ...cambio }, pref), true, JSON.stringify(cambio))
  assert.equal(monitorNeedsUpdate(vivo, { enabled: false }), true)
  assert.equal(monitorNeedsUpdate({ ...vivo, disabled: true }, { enabled: false }), false)
})

const hayLua = spawnSync("lua", ["-v"]).status === 0
const HYPR = fileURLToPath(new URL("../../../../hypr/", import.meta.url))

test("la spec en vivo coincide con la que arma pantalla.lua al recargar", { skip: !hayLua }, () => {
  const casa = mkdtempSync(join(tmpdir(), "pantalla-"))
  const casos: Record<string, MonitorPref> = {
    "Marca Uno": { mode: "2560x1440@239.97Hz", scale: 1.25, enabled: true, mirrorOf: "none", transform: 1, bitdepth: 10, cm: "hdr", sdrBrightness: 1.2, sdrSaturation: 0.9, position: "0x0" },
    "Marca Dos": { enabled: false, mode: "1920x1080@60.00Hz" },
    "Marca \"Tres\" \\ rara": { mirrorOf: "DP-1", position: "-1920x0" },
    "Marca Cuatro": {},
  }
  try {
    mkdirSync(join(casa, ".config", "gigishell"), { recursive: true })
    writeFileSync(join(casa, ".config", "gigishell", "display.json"), JSON.stringify({ monitors: casos }))
    const enVivo = Object.entries(casos).map(([desc, p]) =>
      buildMonitorSpecLua({ name: `desc:${desc}`, position: p.position ?? "auto", pref: p }))
    writeFileSync(join(casa, "comparar.lua"), `
      package.path = ${JSON.stringify(HYPR + "?.lua;")} .. package.path
      local function plano(t)
        local claves = {}
        for k in pairs(t) do claves[#claves + 1] = k end
        table.sort(claves)
        local partes = {}
        for _, k in ipairs(claves) do partes[#partes + 1] = k .. "=" .. tostring(t[k]) end
        return table.concat(partes, ";")
      end
      hl = { monitor = function(t) print("recarga " .. plano(t)) end }
      require("gigishell.pantalla")
      for _, spec in ipairs({ ${enVivo.join(",\n")} }) do
        -- pantalla.lua normaliza números y manda la escala como cadena igual que aquí.
        print("vivo " .. plano(spec))
      end
    `)
    const lineas = execFileSync("lua", [join(casa, "comparar.lua")], { env: { HOME: casa, PATH: process.env.PATH }, encoding: "utf8" })
      .trim().split("\n")
    const de = (origen: string) => lineas.filter((l) => l.startsWith(origen)).map((l) => l.slice(origen.length)).sort()
    assert.equal(de("recarga ").length, Object.keys(casos).length)
    assert.deepEqual(de("vivo "), de("recarga "))
  } finally {
    rmSync(casa, { recursive: true, force: true })
  }
})

test("el modo va a Hyprland sin «Hz» y la resolución nativa es la de más píxeles", () => {
  assert.equal(modeToHyprctl("2560x1440@239.97Hz"), "2560x1440@239.97")
  assert.equal(modeToHyprctl("preferred"), "preferred")
  assert.deepEqual(nativeResolution(["1920x1080@60Hz", "3840x2160@30Hz", "preferred"]), { w: 3840, h: 2160 })
  assert.equal(nativeResolution(["preferred"]), null)
})

test("la descripción de un monitor llega intacta a Lua aunque traiga comillas o barras",
  { skip: spawnSync("lua", ["-v"]).status !== 0 }, () => {
    const rara = 'Marca "X" \\ modelo]] 27\''
    assert.equal(execFileSync("lua", ["-e", `io.write(${luaString(rara)})`], { encoding: "utf8" }), rara)
  })
