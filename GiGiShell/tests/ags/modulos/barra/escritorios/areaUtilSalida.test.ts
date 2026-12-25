// Área que deja libre la barra, según `hyprctl -j monitors`: de ella salen el tamaño y el recorte
// de las miniaturas.
import { test } from "node:test"
import assert from "node:assert/strict"
import { execAsync, simular, sistema } from "../../../servicios/energia/_falsos.ts"

simular({ "ags/process": { execAsync } })
const a = await import("../../../../../ags/modulos/barra/escritorios/areaUtilSalida.ts")
const monitor = { name: "DP-1", width: 2560, height: 1440, scale: 1.25, transform: 0, reserved: [0, 38, 0, 0] }
const pedir = (datos: string, salida = "DP-1") => { sistema.responder = () => datos; return a.obtenerAreaUtilSalida(salida) }

test("reserved es lógico y el resultado físico; una salida girada intercambia ancho y alto", async () => {
  assert.deepEqual(await pedir(JSON.stringify([monitor])), { ancho: 2560, alto: 1392, recorte: [0, 48, 0, 0] })
  assert.deepEqual(a.calcularAreaUtil({ ...monitor, scale: 1, transform: 3, reserved: [10, 20, 30, 40] }),
    { ancho: 1400, alto: 2500, recorte: [10, 20, 30, 40] })
  assert.deepEqual(a.calcularAreaUtil({ ...monitor, reserved: [] }).recorte, [0, 0, 0, 0])
})

test("si no se puede saber devuelve null en vez de un área imposible", async () => {
  for (const datos of ["", "unknown request", "{}", "[]", JSON.stringify([{ name: "DP-1" }])]) {
    assert.equal(await pedir(datos), null, datos)
  }
  assert.equal(await pedir(JSON.stringify([monitor]), "HDMI-1"), null)
  assert.equal(await pedir(JSON.stringify([monitor]), ""), null)
})

test("comparar áreas, incluido el «no se sabe»", () => {
  const area = a.calcularAreaUtil(monitor)
  assert.ok(a.mismaArea(area, { ...area }))
  assert.ok(!a.mismaArea(area, { ...area, recorte: [0, 0, 0, 48] }))
  assert.ok(a.mismaArea(null, null))
  assert.ok(!a.mismaArea(area, null))
})
