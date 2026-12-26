// Interruptores de «Funciones» en la barra: a qué servicio va cada uno.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular } from "../../../servicios/energia/_falsos.ts"

const llamadas: unknown[] = []
const s = <T>(v: T) => createState(v)[0]
simular({
  ags: { createState, createComputed: (deps: any[], f: (...a: any[]) => unknown) => ({ get: () => f(...deps.map((d) => d.get())) }) },
  "../../../servicios/energia/mantenerDespierto": {
    fijarMantenerDespiertoActivo: (v: boolean) => llamadas.push(["despierto", v]), mantenerDespiertoActivo: s(true),
    pedirSegundosMantenerDespierto: "pedir", tiempoRestanteMantenerDespierto: s(90),
  },
  "../../../servicios/energia/tiempoMantenerDespierto": {
    textoChipMantenerDespierto: (a: boolean, r: number) => `wake ${a} ${r}`,
    textoChipSuspensionFalsa: (a: boolean, r: number, sup: boolean) => `falsa ${a} ${r} ${sup}`,
  },
  "../../../servicios/energia/suspensionFalsa": {
    alternarSuspensionFalsa: () => llamadas.push("alternar"), plazoSuprimidoPorWakeUp: s(true),
    segundosParaSuspensionReal: s(5), suspensionFalsaActiva: s(false),
  },
  "./OpcionesMantenerDespierto": { default: "opcionesW" }, "./OpcionesSuspensionFalsa": { default: "opcionesS" },
})
const { FUNCIONES_BARRA: f } = await import("../../../../../ags/modulos/barra/funciones/registro.ts")

test("cada interruptor manda en su servicio y enseña su estado", () => {
  assert.deepEqual(f.map((x) => x.etiqueta), ["CPU / RAM", "Wake up", "Suspensión falsa"])
  assert.equal(f[0].habilitada.get(), false, "CPU/RAM apagado al arrancar")
  f[0].alternar(true)
  assert.equal(f[0].habilitada.get(), true)
  f[1].alternar(false); f[2].alternar(true)
  assert.deepEqual(llamadas, [["despierto", false], "alternar"])
  assert.deepEqual([f[1].estado!.get(), f[2].estado!.get()], ["wake true 90", "falsa false 5 true"])
  assert.equal(f[1].mientrasVisible as unknown, "pedir")
})
