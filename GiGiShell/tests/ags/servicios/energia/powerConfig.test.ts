import { test } from "node:test"
import assert from "node:assert/strict"
import { crearPowerConfigPredeterminada, normalizarPowerConfig } from "../../../../ags/servicios/energia/powerConfig.ts"

test("rechaza formas raíz no válidas y devuelve valores predeterminados independientes", () => {
  // Copia profunda: con una compartida, mutar `otra` cambiaría también lo esperado.
  const base = structuredClone(crearPowerConfigPredeterminada())
  for (const valor of [null, undefined, "{}", 4, []]) assert.deepEqual(normalizarPowerConfig(valor), base)
  const otra = crearPowerConfigPredeterminada()
  otra.idleDpms.min = 99
  otra.sfFreezeApps.push("ejemplo")
  assert.deepEqual(crearPowerConfigPredeterminada(), base)
})

test("una tasa de refresco con decimales se redondea", () => {
  assert.equal(normalizarPowerConfig({ refreshHz: 144.6 }).refreshHz, 145)
})
