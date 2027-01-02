import assert from "node:assert/strict"
import test from "node:test"
import { createState, simular } from "../../servicios/energia/_falsos.ts"

const [visible, ponerVisible] = createState(false)
let inicios = 0
let cierres = 0
let publicar: ((velocidad: { up: string; down: string }) => void) | null = null

simular({
  ags: { createState },
  "../../estado/shell": { quickSettingsVisible: visible },
  "../../servicios/red/muestreoVelocidad": {
    observarVelocidadRed: (callback: (velocidad: { up: string; down: string }) => void) => {
      inicios++
      publicar = callback
      return () => { cierres++ }
    },
  },
})

const { netSpeed } = await import("../../../../ags/modulos/ajustes-rapidos/velocidadRedQs.ts")

test("el muestreo arranca una sola vez al abrir y se detiene y reinicia al cerrar", () => {
  assert.deepEqual(netSpeed.get(), { up: "0B", down: "0B" })

  ponerVisible(true)
  ponerVisible(true)
  assert.equal(inicios, 1)
  publicar!({ up: "3 KB/s", down: "14 KB/s" })
  assert.deepEqual(netSpeed.get(), { up: "3 KB/s", down: "14 KB/s" })

  ponerVisible(false)
  assert.equal(cierres, 1)
  assert.deepEqual(netSpeed.get(), { up: "0B", down: "0B" })

  ponerVisible(true)
  assert.equal(inicios, 2)
})
