import test from "node:test"
import assert from "node:assert/strict"
import { ArbitroSonido } from "../../../../../ags/modulos/notificaciones/sonido/arbitro.ts"

function montar() {
  const sonados: string[] = []
  const esperas: { ms: number; ejecutar: () => void }[] = []
  const reloj = { ahora: 100_000 }
  const arbitro = new ArbitroSonido((ms, ejecutar) => esperas.push({ ms, ejecutar }), () => reloj.ahora)
  const ofrecer = (nombre: string, prioridad: number) =>
    arbitro.ofrecer({ prioridad, reproducir: () => sonados.push(nombre) }, reloj.ahora)
  return { sonados, esperas, reloj, ofrecer }
}

test("lo simultáneo se reduce a uno, el de más prioridad", () => {
  const a = montar()
  a.ofrecer("normal", 1); a.ofrecer("alarma", 3); a.ofrecer("otra", 1)
  assert.equal(a.esperas.length, 1)
  a.esperas[0].ejecutar()
  assert.deepEqual(a.sonados, ["alarma"])
})

test("entre dos sonidos pasan al menos dos segundos", () => {
  const a = montar()
  a.ofrecer("uno", 1); a.esperas[0].ejecutar()
  a.reloj.ahora += 500
  a.ofrecer("dos", 1)
  assert.equal(a.esperas[1].ms, 1500)
})

test("si el reloj salta hacia atrás (NTP), el siguiente sonido no queda aplazado horas", () => {
  const a = montar()
  a.ofrecer("uno", 1); a.esperas[0].ejecutar()
  a.reloj.ahora -= 3_600_000
  a.ofrecer("alarma", 3)
  assert.ok(a.esperas[1].ms <= 2000, `espera de ${a.esperas[1].ms} ms`)
})
