// Único dueño del perfil de TLP: qué perfil impone según gaming y ahorro, que un fallo no se
// reintente en bucle y que el modo gaming espere a TLP antes de registrar GameMode.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, relojes, simular, turno, vencer } from "./_falsos.ts"

const [tlpBusy, ocupar] = createState(false)
const [tlpPerfil, ponerPerfil] = createState("auto")
const [powerSaveActive, ahorro] = createState(false)
const [tlpSavInPowerSave, sav] = createState(true)
const [modoGaming, gaming] = createState(false)
const ordenes: string[] = []
let fallar: (() => void) | null = null
const falsoTlp = {
  tlpAvailable: true, tlpBusy, tlpPerfil,
  aplicarPerfilTlp: (p: string, alFallar: () => void) => {
    ordenes.push(p); ocupar(true)
    fallar = () => { alFallar(); ocupar(false) }
  },
}
const terminar = () => { ponerPerfil(ordenes.at(-1)!); ocupar(false) }
simular({
  "gi://GLib": { default: GLib },
  "./tlp": falsoTlp,
  "./powerState": {
    powerSaveActive, tlpSavInPowerSave, modoGaming, hayModoGaming: () => modoGaming.get(),
  },
})
const m = await import("../../../../ags/servicios/energia/tlpPerfil.ts")
m.initTlpPerfil()
m.initTlpPerfil()
beforeEach(() => {
  ponerPerfil("auto"); gaming(false); ahorro(false); sav(true); ocupar(false)
  ordenes.length = 0; relojes.clear()
})

test("ahorro con SAV pone sav, gaming pone ac (y manda), salir de todo vuelve a auto", () => {
  ahorro(true); terminar()
  gaming(true); terminar()
  gaming(false); terminar()
  ahorro(false); terminar()
  assert.deepEqual(ordenes, ["sav", "ac", "sav", "auto"])
})

test("sin SAV el ahorro no impone perfil", () => {
  sav(false); ahorro(true)
  assert.deepEqual(ordenes, [])
})

test("un cambio pedido con el helper ocupado se aplica al liberarse", () => {
  ocupar(true); ahorro(true)
  assert.deepEqual(ordenes, [])
  ocupar(false)
  assert.deepEqual(ordenes, ["sav"])
})

test("un perfil que falla no se reintenta hasta que cambie algún motivo", () => {
  ahorro(true); fallar!()
  ocupar(true); ocupar(false)
  assert.deepEqual(ordenes, ["sav"])
  sav(false); sav(true)
  assert.deepEqual(ordenes, ["sav", "sav"])
})

test("el modo gaming espera a que TLP quede en AC", async () => {
  let listo = false
  gaming(true)
  m.cuandoTlpEnAc().then(() => { listo = true })
  await turno()
  assert.equal(listo, false)
  terminar(); await turno()
  assert.equal(listo, true)
  assert.equal(relojes.size, 0, "el plazo de respaldo se retira")
})

test("ni un fallo ni un helper colgado bloquean el modo gaming", async () => {
  let listo = 0
  gaming(true)
  m.cuandoTlpEnAc().then(() => listo++)
  fallar!(); await turno()
  assert.equal(listo, 1)
  gaming(false); gaming(true) // nuevo intento, que no responde
  m.cuandoTlpEnAc().then(() => listo++)
  await turno()
  assert.equal(listo, 1)
  vencer(); await turno()
  assert.equal(listo, 2)
})
