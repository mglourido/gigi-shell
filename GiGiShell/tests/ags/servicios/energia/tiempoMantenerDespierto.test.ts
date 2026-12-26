import { test } from "node:test"
import assert from "node:assert/strict"
import {
  formatearTiempoRestante, interpretarMinutos, MAXIMO_MINUTOS, normalizarTextoMinutos,
  textoChipMantenerDespierto, textoChipSuspensionFalsa,
  textoTooltipMantenerDespierto, textoTooltipSuspensionFalsa,
} from "../../../../ags/servicios/energia/tiempoMantenerDespierto.ts"

test("campo de minutos: vacío, cero o no numérico = sin límite; con techo", () => {
  for (const t of ["", "  ", "0", "-5", "1.5", "1e3", "diez"]) assert.equal(interpretarMinutos(t), null, t)
  assert.equal(interpretarMinutos(" 007 "), 7)
  assert.equal(interpretarMinutos("999999"), MAXIMO_MINUTOS)
  assert.equal(interpretarMinutos("9".repeat(400)), MAXIMO_MINUTOS)
  assert.equal(normalizarTextoMinutos("0"), "")
  assert.equal(normalizarTextoMinutos("007"), "7")
})

test("cuenta atrás: M:SS, H:MM:SS, redondeo hacia arriba y sin negativos", () => {
  assert.equal(formatearTiempoRestante(59.2), "1:00")
  assert.equal(formatearTiempoRestante(3599), "59:59")
  assert.equal(formatearTiempoRestante(3600), "1:00:00")
  assert.equal(formatearTiempoRestante(-3), "0:00")
  assert.equal(formatearTiempoRestante(NaN), "0:00")
})

test("chips: un plazo suprimido por el Wake up no se enseña como cuenta atrás", () => {
  assert.equal(textoChipSuspensionFalsa(false, 60, true), "OFF")
  assert.equal(textoChipSuspensionFalsa(true, null, true), "sin suspender (Wake up)")
  assert.equal(textoChipSuspensionFalsa(true, null, false), "ON")
  assert.equal(textoChipSuspensionFalsa(true, 61, false), "1:01")
  assert.equal(textoChipMantenerDespierto(true, null), "∞")
  assert.equal(textoChipMantenerDespierto(false, 61), "OFF")
})

test("la explicación de cada modo dice lo que de verdad va a pasar", () => {
  assert.match(textoTooltipMantenerDespierto(null, true), /sin límite\nLa pantalla tampoco se apaga$/)
  assert.match(textoTooltipMantenerDespierto(61, false), /1:01 restantes\nLa pantalla se apaga y bloquea/)
  assert.match(textoTooltipSuspensionFalsa(false, 61, true), /^Apaga el escritorio/)
  assert.match(textoTooltipSuspensionFalsa(true, 61, true), /NO corre/)
  assert.match(textoTooltipSuspensionFalsa(true, null, false), /No hay plazo/)
  assert.match(textoTooltipSuspensionFalsa(true, 61, false), /en 1:01\./)
})
