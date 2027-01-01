import assert from "node:assert/strict"
import { test } from "node:test"
import { ficheros, GLib, relojes, simular, vencer } from "../energia/_falsos.ts"

simular({ "gi://GLib": { default: GLib } })
const { observarVelocidadRed } = await import("../../../../ags/servicios/red/muestreoVelocidad.ts")

test("publica cambios, detiene el reloj y vuelve a tomar la muestra inicial", (t) => {
  let tiempo = 1_000
  t.mock.method(Date, "now", () => tiempo)
  const datos = (rx: number, tx: number) => ficheros.set("/proc/net/dev", `eth0: ${rx} 0 0 0 0 0 0 0 ${tx}`)
  const muestras: Array<{ up: string, down: string }> = []

  datos(100, 50)
  const cerrar = observarVelocidadRed(muestra => muestras.push(muestra))
  assert.equal(relojes.size, 1)
  assert.deepEqual(muestras, [])
  tiempo += 1_000
  datos(300, 150)
  vencer()
  tiempo += 1_000
  datos(500, 250)
  vencer()
  assert.deepEqual(muestras, [{ down: "200B/s", up: "100B/s" }])

  cerrar()
  assert.equal(relojes.size, 0)
  tiempo += 60_000
  datos(5_000, 2_500)
  const cerrarDeNuevo = observarVelocidadRed(muestra => muestras.push(muestra))
  tiempo += 1_000
  datos(5_025, 2_510)
  vencer()
  assert.deepEqual(muestras.at(-1), { down: "25B/s", up: "10B/s" })
  cerrarDeNuevo()
})
