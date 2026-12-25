import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../servicios/energia/_falsos.ts"

let limpiar: (() => void)[] = []
simular({ "ags": { onCleanup: (fn: () => void) => limpiar.push(fn) } })
const { crearCicloVida } = await import("../../../ags/utilidades/cicloVida.ts")

test("una limpieza que lanza no deja las demás sin ejecutar, y cada una corre una vez", () => {
  limpiar = []
  const ciclo = crearCicloVida()
  let veces = 0
  ciclo.registrar(() => { throw new Error("rota") })
  const soltar = ciclo.registrar(() => { veces++ })
  ciclo.conectarSenales({ connect: (s) => { if (s === "mala") throw new Error("x"); return 1 }, disconnect: () => { veces += 10 } }, ["mala", "buena"], () => {})
  limpiar[0]()
  soltar()
  assert.equal(veces, 11)
  ciclo.registrar(() => { veces += 100 }) // registrada tarde: se libera en el acto
  assert.equal(veces, 111)
})
