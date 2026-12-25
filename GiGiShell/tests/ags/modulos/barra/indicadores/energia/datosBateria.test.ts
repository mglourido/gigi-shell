import { test } from "node:test"
import assert from "node:assert/strict"
import {
  claseEstadoBateria, clasesSegmentosBateria, formatearTiempoBateria, mismosSegmentos, SEGMENTOS_BATERIA,
} from "../../../../../../ags/modulos/barra/indicadores/energia/datosBateria.ts"

const con = (s: string[][], clase: string) => s.flatMap((c, i) => (c.includes(clase) ? [i] : []))
const ver = (pct: number, cargando = false, completa = false) => {
  const s = clasesSegmentosBateria(pct, cargando, completa)
  return { llenos: con(s, "filled"), aviso: con(s, "warn"), carga: con(s, "charging-blink"), baja: con(s, "low-blink") }
}

test("descargando: segmentos llenos y aviso en la mitad baja del último", () => {
  assert.deepEqual(ver(100), { llenos: [0, 1, 2, 3, 4], aviso: [], carga: [], baja: [] })
  assert.deepEqual(ver(21), { llenos: [0, 1], aviso: [1], carga: [], baja: [] })
  assert.deepEqual(ver(31), { llenos: [0, 1], aviso: [], carga: [], baja: [] })
  assert.deepEqual(ver(15), { llenos: [0], aviso: [0], carga: [], baja: [] })
})

test("batería baja parpadea, también a cero; cargando nunca se pinta como baja", () => {
  for (const pct of [0, 10]) assert.deepEqual(ver(pct).baja, [0])
  assert.deepEqual(ver(5, true), { llenos: [], aviso: [], carga: [0], baja: [] })
  assert.equal(claseEstadoBateria(10, false), "low")
  assert.equal(claseEstadoBateria(5, true), "charging")
  assert.equal(claseEstadoBateria(11, false), "normal")
})

test("cargando: parpadea el segmento en curso; llena, ninguno", () => {
  assert.deepEqual(ver(50, true), { llenos: [0, 1], aviso: [], carga: [2], baja: [] })
  assert.deepEqual(ver(100, true).carga, [])
  assert.deepEqual(ver(99, true, true).carga, [])
})

test("lecturas fuera de rango de UPower se acotan; la comparación es por contenido", () => {
  assert.equal(clasesSegmentosBateria(250, false, false).length, SEGMENTOS_BATERIA)
  assert.ok(mismosSegmentos(clasesSegmentosBateria(250, false, false), clasesSegmentosBateria(100, false, false)))
  assert.ok(mismosSegmentos(clasesSegmentosBateria(-4, false, false), clasesSegmentosBateria(0, false, false)))
  assert.ok(!mismosSegmentos(clasesSegmentosBateria(15, false, false), clasesSegmentosBateria(80, false, false)))
})

test("tiempo restante", () => {
  assert.equal(formatearTiempoBateria(30), "1 min")
  assert.equal(formatearTiempoBateria(3540), "59 min")
  assert.equal(formatearTiempoBateria(3541), "1 h 0 min")
})
