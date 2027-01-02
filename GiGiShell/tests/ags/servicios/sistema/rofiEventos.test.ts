import assert from "node:assert/strict"
import test from "node:test"
import { crearObservadorCapaRofi } from "../../../../ags/servicios/sistema/rofiEventos.ts"

test("comparte señales y publica solo aperturas y cierres de Rofi", () => {
  let conectar = 0
  let desconectar = 0
  let callback: ((_origen: unknown, nombre: string, datos: string) => void) | null = null
  const observador = crearObservadorCapaRofi({
    connect: (_senal, f) => { conectar++; callback = f; return 9 },
    disconnect: (id) => { assert.equal(id, 9); desconectar++ },
  })
  const eventos: unknown[] = []
  const bajaUno = observador.suscribir((evento) => eventos.push(evento))
  const bajaDos = observador.suscribir((evento) => eventos.push(evento))
  assert.equal(conectar, 1)

  callback!(null, "openlayer", "otra-capa")
  callback!(null, "openlayer", " Rofi - Apps ")
  callback!(null, "workspacev2", "4,4")
  callback!(null, "closelayer", "ROFI - Apps")
  assert.deepEqual(eventos, [
    { tipo: "abierta", namespace: " Rofi - Apps " },
    { tipo: "abierta", namespace: " Rofi - Apps " },
    { tipo: "escritorio", datos: "4,4" },
    { tipo: "escritorio", datos: "4,4" },
    { tipo: "cerrada", namespace: "ROFI - Apps" },
    { tipo: "cerrada", namespace: "ROFI - Apps" },
  ])
  assert.equal(observador.estaAbierta(), false)
  bajaUno(); bajaUno()
  assert.equal(desconectar, 0)
  bajaDos()
  assert.equal(desconectar, 1)
})
