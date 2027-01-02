import * as intervalos from "../../../../../ags/utilidades/intervalos.ts"
import { test } from "node:test"
import assert from "node:assert/strict"
import * as t from "../../../../../ags/modulos/calendario/reloj/tiempos.ts"
import { cronometroInicial, temporizadorInicial } from "../../../../../ags/modulos/calendario/reloj/tipos.ts"

test("temporizador: la pausa congela lo que falta y continuar no lo cuenta", () => {
  let tm = t.iniciarTemporizador(temporizadorInicial(60_000), 1000)
  assert.equal(t.restanteTemporizador(tm, 21_000), 40_000)
  tm = t.pausarTemporizador(tm, 21_000)
  assert.equal(t.restanteTemporizador(tm, 999_000), 40_000)
  tm = t.continuarTemporizador(tm, 999_000)
  assert.equal(t.haVencido(tm, 1_038_999), false)
  assert.equal(t.haVencido(tm, 1_039_000), true)
  assert.equal(t.restanteTemporizador(tm, 5_000_000), 0)
  assert.equal(t.restanteTemporizador(t.cancelarTemporizador(tm), 5_000_000), 60_000)
})

test("temporizador: sin duración no arranca, y cambiarla en marcha no mueve el vencimiento", () => {
  const vacio = temporizadorInicial(0)
  assert.equal(t.iniciarTemporizador(vacio, 0), vacio)
  const corriendo = t.iniciarTemporizador(temporizadorInicial(60_000), 0)
  assert.equal(t.fijarDuracion(corriendo, 5000).venceEn, 60_000)
  assert.equal(t.restanteTemporizador(t.fijarDuracion(temporizadorInicial(), -10), 0), 0)
  assert.equal(t.fijarDuracion(corriendo, 5000).duracionMs, 5000)
  assert.equal(t.fijarDuracion(temporizadorInicial(), -10).duracionMs, 0)
})

test("cronómetro: suma tramos, ignora dobles clics y no resta si el reloj retrocede", () => {
  let c = t.iniciarCronometro(cronometroInicial(), 1000)
  assert.equal(t.iniciarCronometro(c, 5000), c)
  c = t.pausarCronometro(c, 3000)
  assert.equal(t.pausarCronometro(c, 9000), c)
  c = t.iniciarCronometro(c, 10_000)
  assert.equal(t.transcurrido(c, 11_500), 3500)
  assert.equal(t.transcurrido(c, 0), 2000)
  assert.equal(t.transcurrido(t.reiniciarCronometro(), 11_500), 0)
})

test("formato: la cuenta atrás redondea hacia arriba y el cronómetro hacia abajo", () => {
  assert.equal(t.formatearRestante(1), "00:01")
  assert.equal(t.formatearRestante(0), "00:00")
  assert.equal(t.formatearRestante(3_599_001), "1:00:00")
  assert.equal(t.formatearCronometro(59_999), "00:59.9")
  assert.equal(t.formatearCronometro(3_600_000), "1:00:00.0")
  assert.equal(t.formatearCronometroCorto(59_999), "00:59")
  assert.equal(t.formatearCronometroCorto(-5), "00:00")
})

test("el siguiente tick cae donde cambia la cifra, contando hacia abajo y hacia arriba", () => {
  assert.equal(intervalos.msHastaSiguienteTick(5300), 300)
  assert.equal(intervalos.msHastaSiguienteTick(5000), 1000)
  assert.equal(intervalos.msHastaSiguienteTickAscendente(5300, 1000), 700)
  assert.equal(intervalos.msHastaSiguienteTickAscendente(5000, 1000), 1000)
})
