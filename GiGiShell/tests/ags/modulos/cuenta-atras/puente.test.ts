// Órdenes `ags request` con las que un script externo abre y cierra la cuenta atrás.
import { test } from "node:test"
import assert from "node:assert/strict"
import { ejecutados, execAsync, simular } from "../../servicios/energia/_falsos.ts"

const abiertas: any[] = [], cerradas: string[] = []
let valida = true
simular({ "ags/process": { execAsync }, "./CuentaAtras": {
  mostrarCuentaAtras: (o: unknown) => (abiertas.push(o), valida), cerrarCuentaAtras: (id: string) => cerradas.push(id),
} })
const m = await import("../../../../ags/modulos/cuenta-atras/puente.ts")

test("abre con los datos recibidos; cancelar ejecuta la orden del script", async () => {
  assert.equal(m.abrirDesdeFuera(["apagar", "15", "id=x", "ayuda=Pulsa = para salir", "cancelar=kill 1; rm /t"]), "ok")
  const { cancelar, ...resto } = abiertas[0]
  assert.deepEqual(resto, { accion: "apagar", segundos: 15, id: "x", ayuda: "Pulsa = para salir" })
  await cancelar()
  assert.deepEqual(ejecutados, [["sh", "-c", "kill 1; rm /t"]])
})

test("responde con error si falta algo o no es válido", () => {
  for (const args of [[], ["apagar", "5"], ["apagar", "5", "id=x", "ayuda=a"], ["apagar", "5", "id=", "ayuda=a", "cancelar=c"]]) {
    assert.match(m.abrirDesdeFuera(args), /^error/)
  }
  assert.equal(abiertas.length, 1)
  valida = false
  assert.match(m.abrirDesdeFuera(["x", "n", "id=i", "ayuda=a", "cancelar=c"]), /^error/)
  assert.match(m.cerrarDesdeFuera([]), /^error/)
  assert.equal(m.cerrarDesdeFuera(["id=x"]), "ok")
  assert.deepEqual(cerradas, ["x"])
})
