import { test } from "node:test"
import assert from "node:assert/strict"
import { crearPowerConfigPredeterminada, normalizarPowerConfig } from "../../../../ags/servicios/energia/powerConfig.ts"

test("rechaza formas raíz no válidas y devuelve valores predeterminados independientes", () => {
  const base = crearPowerConfigPredeterminada()
  for (const valor of [null, undefined, "{}", 4, []]) assert.deepEqual(normalizarPowerConfig(valor), base)
  const otra = crearPowerConfigPredeterminada()
  otra.idleDpms.min = 99
  otra.sfFreezeApps.push("ejemplo")
  assert.notDeepEqual(otra, crearPowerConfigPredeterminada())
  assert.deepEqual(crearPowerConfigPredeterminada(), base)
})

test("normaliza cada valor roto sin descartar los demás ajustes", () => {
  const base = crearPowerConfigPredeterminada()
  const actual = normalizarPowerConfig({
    ...base,
    thresholdPct: 250,
    brightnessPct: -5,
    refreshHz: 144.6,
    idleDpms: { min: 0, on: false },
    idleLock: "roto",
    sfFreezeApps: ["  app-a ", "", 7, "app-a"],
    sfSuspendMin: 9999,
    sfTlp: "turbo",
  })
  assert.deepEqual({
    thresholdPct: actual.thresholdPct,
    brightnessPct: actual.brightnessPct,
    refreshHz: actual.refreshHz,
    idleDpms: actual.idleDpms,
    idleLock: actual.idleLock,
    sfFreezeApps: actual.sfFreezeApps,
    sfSuspendMin: actual.sfSuspendMin,
    sfTlp: actual.sfTlp,
  }, {
    thresholdPct: 100,
    brightnessPct: 0,
    refreshHz: 145,
    idleDpms: { min: base.idleDpms.min, on: false },
    idleLock: base.idleLock,
    sfFreezeApps: ["app-a"],
    sfSuspendMin: 1440,
    sfTlp: base.sfTlp,
  })
})
