import test from "node:test"
import assert from "node:assert/strict"
import bateria from "../../../../../../ags/modulos/notificaciones/rules/condiciones/bateria.ts"

test("la batería baja se retira cuando la batería sube, y se deja de vigilar", () => {
  const senales = new Map<number, () => void>()
  const falsa = {
    percentage: 0.15,
    leerPorcentaje() { return this.percentage },
    observarPorcentaje(cb: () => void) {
      senales.set(1, cb)
      return () => { senales.delete(1) }
    },
  }
  let resueltas = 0
  const soltar = bateria.vigilar({} as any, () => resueltas++, { bateria: () => falsa })
  const cambiar = (p: number) => { falsa.percentage = p; for (const cb of senales.values()) cb() }
  cambiar(0.12)
  cambiar(0.15)
  assert.equal(resueltas, 0)
  cambiar(0.16)
  assert.equal(resueltas, 1)
  soltar()
  assert.equal(senales.size, 0)
})
