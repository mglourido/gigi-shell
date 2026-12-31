import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular } from "./_falsos.ts"
import type { TlpMode } from "../../../../ags/servicios/energia/tlpPerfilCalculo.ts"

const [tlpMode, ponerModo] = createState<TlpMode | null>("normal")
const [tlpBusy, ocupado] = createState(false)
const [powerSaveActive, ahorro] = createState(false)
const [tlpAutoInPowerSave] = createState(true)
const ordenes: TlpMode[] = []
let pendiente: { modo: TlpMode, terminar: (ok: boolean) => void } | null = null

simular({
  "./tlp": {
    tlpAvailable: true, tlpMode, tlpBusy,
    aplicarConfiguracionTlp: (modo: TlpMode, terminar: (ok: boolean) => void) => {
      assert.equal(tlpBusy.get(), false)
      if (modo === tlpMode.get()) return terminar(true)
      ordenes.push(modo)
      pendiente = { modo, terminar }
      ocupado(true)
    },
  },
  "./powerState": { powerSaveActive, tlpAutoInPowerSave },
})

const { initTlpAuto, fijarModoTlpSuspensionFalsa: suspension, seleccionarModoTlp } =
  await import("../../../../ags/servicios/energia/tlpAuto.ts")

function termina(ok = true) {
  const aplicacion = pendiente
  assert.ok(aplicacion, "hay una configuración en vuelo")
  pendiente = null
  if (ok) ponerModo(aplicacion.modo)
  aplicacion.terminar(ok)
  ocupado(false)
}

test("la limpieza de la suspensión falsa al arrancar no adelanta el automatismo", () => {
  ahorro(true)
  suspension(null)
  assert.deepEqual(ordenes.splice(0), [])
  ahorro(false)
})

test("salir del ahorro con el helper ocupado restaura al quedar libre", () => {
  initTlpAuto()
  ahorro(true)
  ahorro(false)
  assert.deepEqual(ordenes.splice(0), ["ahorro"])
  termina()
  assert.deepEqual(ordenes.splice(0), ["normal"])
  termina()
})

test("salir de la suspensión falsa mantiene Ahorro cuando la batería sigue baja", () => {
  suspension("ahorro")
  termina()
  ahorro(true)
  suspension(null)
  assert.deepEqual(ordenes.splice(0), ["ahorro"])
  assert.equal(tlpMode.get(), "ahorro")
  ahorro(false)
  termina()
  assert.deepEqual(ordenes.splice(0), ["normal"])
})

test("la suspensión falsa puede solicitar Normal temporalmente sobre el ahorro de batería", () => {
  ahorro(true)
  termina()
  suspension("normal")
  termina()
  suspension(null)
  termina()
  ahorro(false)
  termina()
  assert.deepEqual(ordenes.splice(0), ["ahorro", "normal", "ahorro", "normal"])
})

test("una restauración fallida conserva el modo previo para el siguiente cambio", () => {
  ahorro(true)
  termina()
  ahorro(false)
  termina(false)
  ocupado(true)
  ocupado(false)
  assert.equal(tlpMode.get(), "ahorro")
  assert.deepEqual(ordenes.splice(0), ["ahorro", "normal"])
  ahorro(true)
  ahorro(false)
  termina()
  assert.equal(tlpMode.get(), "normal")
  assert.deepEqual(ordenes.splice(0), ["normal"])
})

test("un fallo al entrar no dispara otro intento ni una restauración innecesaria", () => {
  ahorro(true)
  termina(false)
  ahorro(false)
  assert.deepEqual(ordenes.splice(0), ["ahorro"])
  assert.equal(tlpMode.get(), "normal")
})

test("una configuración manual se mantiene hasta el siguiente ahorro de batería", () => {
  ahorro(true)
  termina()
  seleccionarModoTlp("normal")
  termina()
  ahorro(false)
  assert.deepEqual(ordenes.splice(0), ["ahorro", "normal"])
  ahorro(true)
  termina()
  ahorro(false)
  termina()
  assert.deepEqual(ordenes.splice(0), ["ahorro", "normal"])
})

test("pulsar el modo que ya puso el ahorro no cuenta como selección manual", () => {
  ahorro(true)
  termina()
  seleccionarModoTlp("ahorro")
  ahorro(false)
  termina()
  assert.deepEqual(ordenes.splice(0), ["ahorro", "normal"])
})

test("la suspensión falsa manda sobre la selección manual y la devuelve al salir", () => {
  ahorro(true)
  termina()
  seleccionarModoTlp("normal")
  termina()
  assert.deepEqual(ordenes.splice(0), ["ahorro", "normal"])
  suspension("ahorro")
  termina()
  suspension(null)
  termina()
  assert.deepEqual(ordenes.splice(0), ["ahorro", "normal"])
  ahorro(false)
  assert.deepEqual(ordenes.splice(0), [])
})

test("una selección manual durante la suspensión falsa se mantiene al salir", () => {
  suspension("ahorro")
  termina()
  seleccionarModoTlp("normal")
  termina()
  suspension(null)
  assert.deepEqual(ordenes.splice(0), ["ahorro", "normal"])
  suspension("ahorro")
  termina()
  suspension(null)
  termina()
  assert.deepEqual(ordenes.splice(0), ["ahorro", "normal"])
})

test("un modo desconocido se conserva hasta que el usuario seleccione una configuración", () => {
  ponerModo(null)
  ahorro(true)
  suspension("ahorro")
  assert.deepEqual(ordenes, [])
  seleccionarModoTlp("normal")
  termina()
  ahorro(false)
  suspension(null)
  assert.deepEqual(ordenes.splice(0), ["normal"])
})
