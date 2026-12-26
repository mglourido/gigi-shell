// Tasa de refresco en ahorro: solo baja, no persiste nada y al salir devuelve el modo exacto.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, execAsync, simular, sistema, turno } from "./_falsos.ts"

const [activo, ahorrar] = createState(false)
const [opcion, ponerOpcion] = createState(true)
const [hz, ponerHz] = createState(60)
const modoAntesDelAhorro = new Map<string, string>()
const cambios: string[] = []
let alAplicar = () => {}
const MODOS = ["2560x1440@165.00Hz", "2560x1440@120.00Hz", "2560x1440@60.00Hz"]
const monitores = [
  { name: "DP-1", width: 2560, height: 1440, refreshRate: 165.0001, availableModes: MODOS, disabled: false },
  { name: "HDMI-A-1", width: 2560, height: 1440, refreshRate: 60, availableModes: MODOS, disabled: false },
  { name: "DP-9", width: 2560, height: 1440, refreshRate: 165, availableModes: MODOS, disabled: true },
]
simular({
  ags: { createState },
  "ags/process": { execAsync },
  "../pantalla/service": {
    modoAntesDelAhorro,
    aplicarModoTemporal: async (mon: any, modo: string) => {
      cambios.push(`${mon.name} ${modo}`)
      monitores.find((m) => m.name === mon.name)!.refreshRate = parseFloat(modo.split("@")[1])
      alAplicar()
    },
  },
  "./powerState": { powerSaveActive: activo, reduceRefreshInPowerSave: opcion, powerSaveRefreshHz: hz },
})
sistema.responder = () => JSON.stringify(monitores)
const { initRefrescoAhorro } = await import("../../../../ags/servicios/energia/refrescoAhorro.ts")
const reposar = async () => { for (let i = 0; i < 6; i++) await turno() }
initRefrescoAhorro()

beforeEach(async () => {
  ahorrar(false); ponerOpcion(true); ponerHz(60); await reposar()
  sistema.responder = () => JSON.stringify(monitores)
  monitores[0].refreshRate = 165.0001; cambios.length = 0
})

test("baja solo lo que vaya más rápido y al salir lo devuelve", async () => {
  ahorrar(true); await reposar()
  assert.deepEqual(cambios, ["DP-1 2560x1440@60.00Hz"])
  assert.deepEqual([...modoAntesDelAhorro], [["DP-1", "2560x1440@165.00Hz"]])
  ahorrar(false); await reposar()
  assert.deepEqual(cambios, ["DP-1 2560x1440@60.00Hz", "DP-1 2560x1440@165.00Hz"])
  assert.equal(modoAntesDelAhorro.size, 0)
})

test("cambiar los Hz en ahorro compara con el modo normal, no con el ya bajado", async () => {
  ahorrar(true); await reposar()
  ponerHz(120); await reposar()
  ponerHz(165); await reposar()
  assert.deepEqual(cambios, ["DP-1 2560x1440@60.00Hz", "DP-1 2560x1440@120.00Hz", "DP-1 2560x1440@165.00Hz"])
  assert.equal(modoAntesDelAhorro.size, 0)
})

test("con el ajuste apagado no toca nada, y sin hyprctl tampoco", async () => {
  ponerOpcion(false); ahorrar(true); await reposar()
  sistema.responder = () => { throw new Error("sin compositor") }
  ponerOpcion(true); await reposar()
  assert.deepEqual(cambios, [])
})

test("si el usuario retira su apunte, no se le devuelve el modo anterior", async () => {
  ahorrar(true); await reposar()
  modoAntesDelAhorro.delete("DP-1")
  cambios.length = 0
  ahorrar(false); await reposar()
  assert.deepEqual(cambios, [])
})

test("varios cambios seguidos dan una sola pasada efectiva", async () => {
  ahorrar(true); ponerHz(120); ponerHz(60)
  await reposar()
  assert.deepEqual(cambios, ["DP-1 2560x1440@60.00Hz"])
})

test("salir del ahorro mientras se está aplicando no deja la pantalla bajada", async () => {
  alAplicar = () => { alAplicar = () => {}; ahorrar(false) }
  ahorrar(true)
  await reposar()
  assert.deepEqual(cambios, ["DP-1 2560x1440@60.00Hz", "DP-1 2560x1440@165.00Hz"])
})
