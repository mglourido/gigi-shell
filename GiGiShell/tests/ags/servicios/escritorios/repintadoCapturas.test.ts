import assert from "node:assert/strict"
import { test } from "node:test"
import { ejecutados, execAsync, simular, sistema, turno } from "../energia/_falsos.ts"

simular({ "ags/process": { execAsync } })
const { adquirirRepintadoCaptura, iniciarRepintadoCapturas } =
  await import("../../../../ags/servicios/escritorios/repintadoCapturas.ts")

const ordenes = () => ejecutados.flatMap(([, , lua]) =>
  [...lua.matchAll(/GiGiShell\.(vista_en_vivo\w*\([^)]*\))/g)].map(([, orden]) => orden))

test("la limpieza de arranque se ejecuta una vez y los cambios esperan a que termine el envío anterior", async () => {
  let completar!: (salida: string) => void
  sistema.responder = () => new Promise<string>((resolver) => { completar = resolver })
  iniciarRepintadoCapturas()
  await turno()
  iniciarRepintadoCapturas()
  const cerrar = adquirirRepintadoCaptura(7)
  const cerrarOtra = adquirirRepintadoCaptura(8)
  await turno()
  assert.deepEqual(ordenes(), ["vista_en_vivo_limpiar()"])
  sistema.responder = () => ""
  completar("")
  await turno()
  assert.equal(ejecutados.length, 2)
  assert.deepEqual(ordenes(), ["vista_en_vivo_limpiar()", "vista_en_vivo(7, true)", "vista_en_vivo(8, true)"])
  cerrar()
  cerrarOtra()
  await turno()
})

test("dos capturas del mismo escritorio lo sueltan solo al cerrar la última", async () => {
  ejecutados.length = 0
  const cerrarBarra = adquirirRepintadoCaptura(4)
  const cerrarSelector = adquirirRepintadoCaptura(4)
  cerrarBarra()
  cerrarBarra()
  await turno()
  assert.deepEqual(ordenes(), ["vista_en_vivo(4, true)"])
  cerrarSelector()
  await turno()
  assert.deepEqual(ordenes(), ["vista_en_vivo(4, true)", "vista_en_vivo(4, false)"])
})

test("el ritmo global sigue la captura más rápida y vuelve al normal cuando se cierra", async () => {
  ejecutados.length = 0
  const cerrarMiniatura = adquirirRepintadoCaptura(4)
  const cerrarGrande = adquirirRepintadoCaptura(4, 60)
  const cerrarOtroMonitor = adquirirRepintadoCaptura(9, 60)
  cerrarGrande()
  await turno()
  assert.deepEqual(ordenes(), ["vista_en_vivo(4, true)", "vista_en_vivo_fps(60)", "vista_en_vivo(9, true)"])
  cerrarOtroMonitor()
  await turno()
  assert.deepEqual(ordenes().slice(-2), ["vista_en_vivo(9, false)", "vista_en_vivo_fps(30)"])
  cerrarMiniatura()
  await turno()
  assert.equal(ordenes().at(-1), "vista_en_vivo(4, false)")
})
