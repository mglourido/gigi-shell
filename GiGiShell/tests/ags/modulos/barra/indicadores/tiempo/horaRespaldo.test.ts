import { test } from "node:test"
import assert from "node:assert/strict"
import { crearHoraRespaldo } from "../../../../../../ags/modulos/barra/indicadores/tiempo/horaRespaldo.ts"

const fallo = () => { throw new Error("lectura fallida") }

test("muestra XX:XX hasta la primera lectura y vuelve a la hora real al recuperarse", () => {
  const reloj = crearHoraRespaldo()
  let tiempo = 1000
  assert.equal(reloj.leer(fallo, () => tiempo, "24h", false).texto, "XX:XX")
  const leer = () => ({ hora: 23, minuto: 59, segundo: 58, texto: "23:59:58" })
  assert.equal(reloj.leer(leer, () => tiempo, "24h", true).texto, "23:59:58")
  tiempo += 4000
  assert.equal(reloj.leer(fallo, () => tiempo, "24h", true).texto, "00:00:02")
  assert.equal(reloj.leer(fallo, () => tiempo, "12h", false).texto, "12:00 AM")
  assert.equal(reloj.leer(() => ({ hora: 12, minuto: 30, segundo: 0, texto: "12:30 PM" }),
    () => tiempo, "12h", false).texto, "12:30 PM")
})

test("rechaza lecturas inválidas y avanza con el temporizador si falla el tiempo transcurrido", () => {
  const reloj = crearHoraRespaldo()
  reloj.leer(() => ({ hora: 11, minuto: 59, segundo: 59, texto: "11:59:59" }), fallo, "24h", true)
  assert.equal(reloj.leer(() => ({ hora: 25, minuto: 0, segundo: 0, texto: "25:00" }),
    fallo, "24h", true).texto, "11:59:59")
  reloj.avanzar(2000)
  assert.equal(reloj.leer(fallo, fallo, "12h", true).texto, "12:00:01 PM")
})
