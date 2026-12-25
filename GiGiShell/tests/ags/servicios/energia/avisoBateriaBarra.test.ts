import { test } from "node:test"
import assert from "node:assert/strict"
import { createComputed, createState, simular } from "./_falsos.ts"

const [barraAvisoBateria, activar] = createState(true)
const [barraAvisoBateriaUsaUmbralAhorro, usarAhorro] = createState(true)
const [barraAvisoBateriaPct] = createState(30)
const [powerSaveThreshold] = createState(15)
const [bateriaPresente, presente] = createState(true)
const [bateriaCargando, cargando] = createState(false)
const [bateriaNivel, nivel] = createState(10)
simular({
  ags: { createComputed },
  "./powerState": { bateriaCargando, bateriaNivel, bateriaPresente, powerSaveThreshold },
  "../../modulos/ajustes/preferences": {
    barraAvisoBateria, barraAvisoBateriaPct, barraAvisoBateriaUsaUmbralAhorro,
  },
})
const { avisoBateriaBaja } = await import("../../../../ags/servicios/energia/avisoBateriaBarra.ts")
const aviso = () => avisoBateriaBaja.get()

test("avisa solo con batería presente, descargando, activado y bajo el umbral elegido", () => {
  assert.equal(aviso(), true)
  nivel(20); assert.equal(aviso(), false)
  usarAhorro(false); assert.equal(aviso(), true)
  cargando(true); assert.equal(aviso(), false)
  cargando(false); presente(false); assert.equal(aviso(), false)
  presente(true); activar(false); assert.equal(aviso(), false)
})

test("el 0 transitorio de UPower antes de la primera lectura no avisa", () => {
  activar(true); nivel(0)
  assert.equal(aviso(), false)
})
