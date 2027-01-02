// Estado de ahorro: qué lo enciende, qué se suspende con él y cómo se lee y escribe
// ~/.config/power-save/config.json. Un campo que deje de guardarse se pierde sin avisar, y
// `brightnessBefore` es lo único que permite devolver el brillo si AGS muere en ahorro.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ficheros, GLib, relojes, simular, vencer } from "./_falsos.ts"

const RUTA = "/falso/config/power-save/config.json"
const bateria = {
  isPresent: true, charging: false, percentage: 0.8,
  oyentes: new Map<string, () => void>(),
  connect(senal: string, fn: () => void) { this.oyentes.set(senal, fn) },
}
simular({
  "gi://GLib": { default: GLib },
  "gi://AstalBattery": { default: { State: { FULLY_CHARGED: 4 }, get_default: () => bateria } },
  ags: { createState },
})
const RAIZ = "../../../../ags/servicios/energia/powerState.ts"
let n = 0
/** Instancia limpia del módulo, leyendo ese contenido de disco (`undefined` = no hay fichero). */
async function cargar(disco?: unknown): Promise<any> {
  ficheros.clear(); relojes.clear(); bateria.oyentes.clear()
  if (disco !== undefined) ficheros.set(RUTA, typeof disco === "string" ? disco : JSON.stringify(disco))
  return import(`${RAIZ}?${++n}`)
}
const disco = () => JSON.parse(ficheros.get(RUTA)!)
function nivel(pct: number, cargando = false) {
  bateria.percentage = pct / 100; bateria.charging = cargando
  bateria.oyentes.get("notify::percentage")?.()
}
beforeEach(() => { bateria.isPresent = true; bateria.charging = false; bateria.percentage = 0.8 })

const FABRICA = {
  thresholdPct: 15, forcePowerSave: false, suspendNotifFilters: false, pauseWsPreview: true,
  hideSpotifyBar: true, freezeBackground: true, fallbackWave: true, hideMascota: true,
  opaquePanels: false, opaqueWindows: false, reduceBrightness: false, brightnessMode: "fijo",
  brightnessPct: 40, brightnessDropPct: 20, reduceRefresh: false, refreshHz: 60, tlpAuto: false,
  tlpSav: true, idleOverride: false, idleDpms: { min: 2, on: true }, idleLock: { min: 3, on: false },
  idleSuspend: { min: 5, on: true }, brightnessBefore: null, sfLock: true, sfDnd: true,
  sfMuteNotis: true, sfMuteReloj: false, sfLeds: true, sfTlp: "no-tocar", sfPpd: "no-tocar",
  sfFreezeApps: [], sfSuspendMin: 0, sfSustituirReal: false, sfBluetooth: false, sfMuteAudio: false,
}
/** Todo distinto de fábrica: si un campo no se leyera o no se guardara, saldría su valor inicial. */
const PERSONAL = {
  thresholdPct: 33, forcePowerSave: false, suspendNotifFilters: true, pauseWsPreview: false,
  hideSpotifyBar: false, freezeBackground: false, fallbackWave: false, hideMascota: false,
  opaquePanels: true, opaqueWindows: true, reduceBrightness: true, brightnessMode: "relativo",
  brightnessPct: 55, brightnessDropPct: 12, reduceRefresh: true, refreshHz: 90, tlpAuto: true,
  tlpSav: false, idleOverride: true, idleDpms: { min: 7, on: false }, idleLock: { min: 8, on: true },
  idleSuspend: { min: 9, on: false }, brightnessBefore: 0.62, sfLock: false, sfDnd: false,
  sfMuteNotis: false, sfMuteReloj: true, sfLeds: false, sfTlp: "ahorro", sfPpd: "balanced",
  sfFreezeApps: ["app-uno", "app-dos"], sfSuspendMin: 45, sfSustituirReal: true, sfBluetooth: true,
  sfMuteAudio: true,
}

test("sin fichero o ilegible, se guardan los valores de fábrica", async () => {
  for (const contenido of [undefined, "{a medias"]) {
    const m = await cargar(contenido)
    m.guardarBrilloAntesDelAhorro(null)
    assert.deepEqual(disco(), FABRICA)
  }
})

test("cada ajuste guardado vuelve a disco tal cual", async () => {
  const m = await cargar(PERSONAL)
  assert.equal(m.leerBrilloAntesDelAhorro(), 0.62)
  m.guardarBrilloAntesDelAhorro(0.62)
  assert.deepEqual(disco(), PERSONAL)
})

test("un valor roto cae a fábrica o se recorta, sin arrastrar a los demás", async () => {
  const m = await cargar({
    ...PERSONAL, thresholdPct: 250, brightnessPct: -4, brightnessDropPct: "12", refreshHz: 0,
    brightnessMode: "otro", idleDpms: { min: 0, on: false }, idleLock: "no", sfTlp: "turbo", sfPpd: "performance",
    sfFreezeApps: ["  app-uno ", "", 3, "app-uno"], sfSuspendMin: 99999, brightnessBefore: 4,
    pauseWsPreview: "si",
  })
  m.guardarBrilloAntesDelAhorro(m.leerBrilloAntesDelAhorro())
  assert.deepEqual(disco(), {
    ...PERSONAL, thresholdPct: 100, brightnessPct: 0, brightnessDropPct: 20, refreshHz: 60,
    brightnessMode: "fijo", idleDpms: { min: 2, on: false }, idleLock: { min: 3, on: false },
    sfTlp: "no-tocar", sfPpd: "no-tocar", sfFreezeApps: ["app-uno"], sfSuspendMin: 1440,
    brightnessBefore: 1, pauseWsPreview: true,
  })
})

test("los setters sanean y escriben con un solo rebote; el apunte del brillo, al instante", async () => {
  const m = await cargar()
  m.setPowerSaveThreshold(140)
  m.setSfPerfilTlp("x")
  m.setSfPerfilEnergia("performance")
  m.setSfMinutosSuspensionReal(Number.NaN)
  m.setPowerSaveRefreshHz(5000)
  m.setPowerSaveRefreshHz(143.6)
  m.setIdleDpmsAhorro({ min: 0, on: false })
  m.setPowerSaveBrightnessMode("raro")
  m.setSfAppsCongeladas(["a", "a", " "])
  assert.equal(ficheros.has(RUTA), false)
  assert.equal(relojes.size, 1)
  vencer()
  assert.deepEqual(disco(), {
    ...FABRICA, thresholdPct: 100, refreshHz: 144, idleDpms: { min: 1, on: false }, sfFreezeApps: ["a"],
  })
  relojes.clear()
  m.guardarBrilloAntesDelAhorro(0.4)
  assert.equal(disco().brightnessBefore, 0.4)
  assert.equal(relojes.size, 0)
})

const suspensiones = (m: any) => [
  m.wsPreviewSuspended.get(), m.spotifyBarSuspended.get(), m.backgroundJobsSuspended.get(),
  m.spectrumSuspended.get(), m.mascotaSuspended.get(), m.transparenciaSuspendida.get(),
  m.opacidadVentanasForzada.get(), m.notifProcessingSuspended.get(),
]

test("se activa con batería en el umbral o menos, descargando y con lectura real", async () => {
  const m = await cargar()
  for (const [pct, cargando, esperado] of [
    [16, false, false], [15, false, true], [3, false, true], [0, false, false], [10, true, false],
  ] as const) {
    nivel(pct, cargando)
    assert.equal(m.powerSaveActive.get(), esperado, `${pct}% cargando=${cargando}`)
  }
  nivel(10)
  bateria.isPresent = false
  bateria.oyentes.get("notify::is-present")!()
  assert.equal(m.powerSaveActive.get(), false)
  assert.equal(m.batteryStatusText.get().includes("%"), false)
  m.setForcePowerSave(true) // un sobremesa puede forzarlo
  assert.equal(m.powerSaveActive.get(), true)
})

test("publica la batería en entero", async () => {
  const m = await cargar()
  nivel(42.6, true)
  assert.deepEqual([m.bateriaPresente.get(), m.bateriaCargando.get(), m.bateriaNivel.get()], [true, true, 43])
  assert.match(m.batteryStatusText.get(), /43/)
})

test("cada suspensión necesita ahorro activo y su propio interruptor", async () => {
  const m = await cargar()
  nivel(5)
  assert.deepEqual(suspensiones(m), [true, true, true, true, true, false, false, false])
  m.setSuspendNotifFilters(true)
  m.setOpaquePanelsInPowerSave(true)
  m.setOpaqueWindowsInPowerSave(true)
  assert.deepEqual(suspensiones(m), Array(8).fill(true))
  m.setPauseWsPreviewInPowerSave(false)
  m.setHideSpotifyBarInPowerSave(false)
  m.setFreezeBackgroundInPowerSave(false)
  m.setFallbackWaveInPowerSave(false)
  m.setHideMascotaInPowerSave(false)
  assert.deepEqual(suspensiones(m), [false, false, false, false, false, true, true, true])
  nivel(80)
  assert.deepEqual(suspensiones(m), Array(8).fill(false))
})

test("la suspensión falsa enciende las suspensiones del shell sin mentir sobre la batería", async () => {
  const m = await cargar({ pauseWsPreview: false, hideSpotifyBar: false, suspendNotifFilters: true })
  m.fijarMotivoSuspensionFalsa(true)
  assert.equal(m.powerSaveActive.get(), false)
  assert.deepEqual(suspensiones(m), [true, true, true, true, true, true, true, false])
  m.fijarMotivoSuspensionFalsa(false)
  assert.deepEqual(suspensiones(m), Array(8).fill(false))
})

test("desactivar hasta reiniciar apaga también el automático; forzarlo a mano lo recupera", async () => {
  const m = await cargar({ forcePowerSave: true })
  nivel(5)
  m.desactivarAhorroHastaReinicio()
  assert.equal(m.powerSaveActive.get(), false)
  assert.equal(m.forcePowerSave.get(), false)
  nivel(4)
  assert.equal(m.powerSaveActive.get(), false)
  m.setForcePowerSave(true)
  m.setForcePowerSave(false)
  assert.equal(m.powerSaveActive.get(), true)
})

test("el modo gaming excluye al ahorro y el forzado no vuelve al salir", async () => {
  const m = await cargar({ forcePowerSave: true })
  nivel(80)
  assert.equal(m.powerSaveActive.get(), true)
  const visto: boolean[] = []
  m.powerSaveActive.subscribe(() => visto.push(m.hayModoGaming()))
  m.fijarModoGaming(true)
  assert.equal(m.powerSaveActive.get(), false)
  assert.deepEqual(visto, [true], "quien reacciona al ahorro ya ve el modo gaming")
  vencer()
  assert.equal(disco().forcePowerSave, false)
  m.fijarModoGaming(false)
  assert.equal(m.powerSaveActive.get(), false)
  nivel(5)
  assert.equal(m.powerSaveActive.get(), true)
})

test("cada setter, por sí solo, deja su valor en disco", async () => {
  // Uno a uno y en una instancia limpia: el guardado de otro setter taparía al que no guardara.
  const casos: [string, unknown, string][] = [
    ["setPowerSaveThreshold", "thresholdPct", 33], ["setForcePowerSave", "forcePowerSave", true],
    ["setSuspendNotifFilters", "suspendNotifFilters", true], ["setPauseWsPreviewInPowerSave", "pauseWsPreview", false],
    ["setHideSpotifyBarInPowerSave", "hideSpotifyBar", false],
    ["setFreezeBackgroundInPowerSave", "freezeBackground", false],
    ["setFallbackWaveInPowerSave", "fallbackWave", false], ["setHideMascotaInPowerSave", "hideMascota", false],
    ["setOpaquePanelsInPowerSave", "opaquePanels", true], ["setOpaqueWindowsInPowerSave", "opaqueWindows", true],
    ["setReduceBrightnessInPowerSave", "reduceBrightness", true],
    ["setPowerSaveBrightnessMode", "brightnessMode", "relativo"], ["setPowerSaveBrightnessPct", "brightnessPct", 55],
    ["setPowerSaveBrightnessDropPct", "brightnessDropPct", 12], ["setReduceRefreshInPowerSave", "reduceRefresh", true],
    ["setPowerSaveRefreshHz", "refreshHz", 90], ["setTlpAutoInPowerSave", "tlpAuto", true],
    ["setTlpSavInPowerSave", "tlpSav", false], ["setIdleOverrideInPowerSave", "idleOverride", true],
    ["setIdleDpmsAhorro", "idleDpms", { min: 7, on: false }], ["setIdleLockAhorro", "idleLock", { min: 8, on: true }],
    ["setIdleSuspendAhorro", "idleSuspend", { min: 9, on: false }], ["setSfBloquear", "sfLock", false],
    ["setSfNoMolestar", "sfDnd", false], ["setSfSilenciarNotificaciones", "sfMuteNotis", false],
    ["setSfSilenciarReloj", "sfMuteReloj", true], ["setSfApagarLeds", "sfLeds", false],
    ["setSfPerfilTlp", "sfTlp", "ahorro"], ["setSfPerfilEnergia", "sfPpd", "balanced"],
    ["setSfMinutosSuspensionReal", "sfSuspendMin", 45], ["setSfSustituirReal", "sfSustituirReal", true],
    ["setSfApagarBluetooth", "sfBluetooth", true], ["setSfSilenciarAudio", "sfMuteAudio", true],
    ["setSfAppsCongeladas", "sfFreezeApps", ["app-uno"]],
  ].map(([setter, clave, valor]) => [setter as string, valor, clave as string])
  for (const [setter, valor, clave] of casos) {
    const m = await cargar()
    m[setter](valor)
    vencer()
    assert.deepEqual(disco(), { ...FABRICA, [clave]: valor }, setter)
  }
  const ajustables = Object.keys(await cargar()).filter((k) => /^set[A-Z]/.test(k))
  assert.deepEqual(ajustables.sort(), casos.map((c) => c[0]).sort(), "un setter nuevo necesita su caso")
})

test("los minutos hasta la suspensión real no admiten negativos", async () => {
  const m = await cargar()
  for (const [v, queda] of [[-5, 0], [0.4, 0], [2.6, 3]]) {
    m.setSfMinutosSuspensionReal(v)
    vencer()
    assert.equal(disco().sfSuspendMin, queda, String(v))
  }
})
