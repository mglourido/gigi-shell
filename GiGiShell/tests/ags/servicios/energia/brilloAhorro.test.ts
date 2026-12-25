// El vigilante del brillo en ahorro. Lo que deja el equipo mal: no devolver el brillo, devolver uno
// que el usuario ya había cambiado, o perder el apunte del brillo real tras morir AGS.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular } from "./_falsos.ts"

const [brightness, ponerBrillo] = createState(0.8)
const [brightnessSupported, ponerSoportado] = createState(false)
const escrituras: number[] = []
const [powerSaveActive, ahorro] = createState(true)
const [reduceBrightnessInPowerSave] = createState(true)
const [powerSaveBrightnessMode] = createState<"fijo" | "relativo">("relativo")
const [powerSaveBrightnessPct] = createState(40)
const [powerSaveBrightnessDropPct, rebaja] = createState(20)
// Apunte que dejó un AGS muerto en ahorro: el real era 0.8, la pantalla quedó en 0.6.
let apunte: number | null = 0.8
ponerBrillo(0.6)

simular({
  "../pantalla/brightness": {
    brightness, brightnessSupported,
    applyBrightness: (v: number) => { escrituras.push(v); ponerBrillo(v) },
  },
  "./powerState": {
    powerSaveActive, reduceBrightnessInPowerSave, powerSaveBrightnessMode,
    powerSaveBrightnessPct, powerSaveBrightnessDropPct,
    leerBrilloAntesDelAhorro: () => apunte,
    guardarBrilloAntesDelAhorro: (v: number | null) => { apunte = v },
  },
})
const { initBrilloAhorro } = await import("../../../../ags/servicios/energia/brilloAhorro.ts")

const casi = (real: number | null | undefined, esperado: number) =>
  assert.ok(typeof real === "number" && Math.abs(real - esperado) < 1e-9, `${real} ≠ ${esperado}`)

test("sin backend de brillo no escribe nada ni toca el apunte", () => {
  initBrilloAhorro()
  assert.deepEqual(escrituras, [])
  casi(apunte, 0.8)
})

test("un apunte huérfano no se pisa con el brillo ya bajado: se rebaja desde el real", () => {
  ponerSoportado(true)
  casi(apunte, 0.8)
  casi(brightness.get(), 0.6)
})

test("cambiar la rebaja en ahorro recalcula desde el apunte, sin acumular", () => {
  rebaja(30)
  casi(brightness.get(), 0.5)
  rebaja(20)
  casi(brightness.get(), 0.6)
})

test("al salir devuelve el brillo previo y borra el apunte", () => {
  ahorro(false)
  casi(brightness.get(), 0.8)
  assert.equal(apunte, null)
})

test("el eco redondeado del hardware no cuenta como cambio manual", () => {
  ahorro(true)
  ponerBrillo(0.603)
  casi(apunte, 0.8)
  ahorro(false)
  casi(brightness.get(), 0.8)
})

test("si el usuario cambia el brillo en ahorro, ni se reimpone ni se restaura", () => {
  ahorro(true)
  ponerBrillo(0.9)
  assert.equal(apunte, null)
  rebaja(30)
  casi(brightness.get(), 0.9)
  ahorro(false)
  casi(brightness.get(), 0.9)
  rebaja(20)
})

test("entrando ya al mínimo (nada que bajar), el cambio manual también manda", () => {
  ponerBrillo(0.04)
  escrituras.length = 0
  ahorro(true)
  assert.deepEqual(escrituras, [])
  ponerBrillo(0.7)   // el usuario la sube porque no ve
  ahorro(false)
  casi(brightness.get(), 0.7)
})

test("entrando al mínimo y sin tocar nada, al salir queda como estaba", () => {
  ponerBrillo(0.04)
  ahorro(true)
  ahorro(false)
  casi(brightness.get(), 0.04)
  assert.equal(apunte, null)
})
