// La configuración de TLP ligada al ahorro, con el helper root ocupado o fallando.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular } from "./_falsos.ts"

const [tlpMode, ponerModo] = createState<"normal" | "ahorro">("normal")
const [tlpBusy, ocupado] = createState(false)
const [powerSaveActive, ahorro] = createState(false)
const [tlpAutoInPowerSave] = createState(true)
const ordenes: string[] = []

simular({
  "./tlp": {
    tlpAvailable: true, tlpMode, tlpBusy,
    setTlpMode: (m: string) => { ordenes.push(m); ocupado(true) },
  },
  "./powerState": { powerSaveActive, tlpAutoInPowerSave },
})
const { initTlpAuto } = await import("../../../../ags/servicios/energia/tlpAuto.ts")
const termina = (modo: "normal" | "ahorro") => { ponerModo(modo); ocupado(false) }

test("salir del ahorro con el helper aún ocupado restaura al quedar libre", () => {
  initTlpAuto()
  ahorro(true)
  ahorro(false)
  assert.deepEqual(ordenes, ["ahorro"])
  termina("ahorro")
  assert.deepEqual(ordenes, ["ahorro", "normal"])
  termina("normal")
  assert.deepEqual(ordenes, ["ahorro", "normal"])
})

test("si el helper falla no reintenta en bucle ni restaura lo que no puso", () => {
  ordenes.length = 0
  ahorro(true)
  termina("normal")   // falló: sigue en normal
  assert.deepEqual(ordenes, ["ahorro"])
  ahorro(false)
  assert.deepEqual(ordenes, ["ahorro"])
})
