import { test } from "node:test"
import assert from "node:assert/strict"
import { elegirProcesosTop } from "../../../../ags/servicios/sistema/recursosDatos.ts"

test("elige máximo de CPU y RAM por separado", () => {
  const salida = " 0.0 11028 systemd\n 30.4 200 Discord\n 2.0 431032 Web Content\n"
  assert.deepEqual(elegirProcesosTop(salida), { cpu: "Discord (30.4%)", ram: "Web Content (0.4G)" })
})
test("empate: gana el primero (orden de PID)", () => {
  assert.equal(elegirProcesosTop(" 1.0 5 a\n 1.0 5 b").cpu, "a (1.0%)")
  assert.equal(elegirProcesosTop(" 1.0 5 a\n 1.0 5 b").ram, "a (0.0G)")
})
test("vacío o mal formado → null", () => {
  assert.deepEqual(elegirProcesosTop(""), { cpu: null, ram: null })
  assert.deepEqual(elegirProcesosTop("x y z\n1.0 5"), { cpu: null, ram: null })
})
test("comm con espacios repetidos se normaliza como antes", () => {
  assert.equal(elegirProcesosTop(" 999 10 foo   bar ").cpu, "foo bar (999%)")
})
