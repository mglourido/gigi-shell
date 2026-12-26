// El interruptor de Feral GameMode: el hijo ES el registro. Si el shell creyera apagado un hijo
// vivo, el gobernador se quedaría en `performance` sin botón que lo quite.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, simular, sistema, turno } from "./_falsos.ts"
import * as Gio from "../../_procesos.ts"

const [forcePowerSave, forzar] = createState(false)
const gaming: boolean[] = []
let tlp: () => Promise<void> = () => Promise.resolve()
simular({
  "gi://GLib": { default: GLib },
  "gi://Gio": { default: Gio },
  ags: { createState },
  "./powerState": { forcePowerSave, fijarModoGaming: (v: boolean) => gaming.push(v) },
  "./tlpPerfil": { cuandoTlpEnAc: () => tlp() },
})
sistema.programas.add("gamemoded")
const m = await import("../../../../ags/servicios/energia/gamemode.ts")
const registro = () => Gio.procesos.hijos.filter((h) => h.argv[0] === "bash")
const avisos = () => Gio.procesos.argv().filter((a) => a[0] === "notify-send")

beforeEach(async () => {
  tlp = () => Promise.resolve()
  Gio.procesos.fallaAlLanzar = false
  if (m.gamemodeActive.get()) { m.toggleGamemode(); registro().at(-1)?.terminar(); await turno() }
  Gio.procesos.vaciar(); gaming.length = 0; forzar(false)
})

test("al arrancar mata solo registros huérfanos con el argv0 propio", () => {
  m.initGamemode()
  assert.deepEqual(Gio.procesos.argv(), [["pkill", "-f", "^gigishell-gamemode "]])
})

test("activar registra después de TLP y apagar se consuma cuando el hijo muere", async () => {
  let listo!: () => void
  tlp = () => new Promise<void>((r) => { listo = r })
  assert.equal(m.toggleGamemode(), true)
  assert.deepEqual([m.gamemodeActive.get(), gaming, registro().length], [true, [true], 0])
  listo(); await turno()
  assert.deepEqual(registro()[0].argv, ["bash", "-c", "exec -a gigishell-gamemode gamemoded -r"])
  assert.equal(m.toggleGamemode(), false)
  assert.deepEqual(registro()[0].senales, [15])
  assert.equal(m.gamemodeActive.get(), true, "aún no ha muerto")
  registro()[0].terminar()
  assert.deepEqual([m.gamemodeActive.get(), gaming, avisos()], [false, [true, false], []])
})

test("cancelar mientras se espera a TLP no llega a registrar", async () => {
  let listo!: () => void
  tlp = () => new Promise<void>((r) => { listo = r })
  m.toggleGamemode()
  m.toggleGamemode()
  assert.equal(m.gamemodeActive.get(), false)
  listo(); await turno()
  assert.equal(registro().length, 0)
})

test("si el registro muere solo, se apaga y se avisa con su error", async () => {
  m.toggleGamemode(); await turno()
  registro()[0].terminar({ ok: false, stderr: "demonio caído\n" })
  assert.deepEqual([m.gamemodeActive.get(), gaming.at(-1)], [false, false])
  assert.ok(avisos()[0].includes("string:x-gigishell-event:juegos.modo-juego"))
  assert.match(avisos()[0].at(-1)!, /demonio caído/)
})

test("si no se puede lanzar, no queda encendido", async () => {
  Gio.procesos.fallaAlLanzar = (a) => a[0] === "bash"
  m.toggleGamemode(); await turno()
  assert.deepEqual([m.gamemodeActive.get(), gaming, avisos().length], [false, [true, false], 1])
})

test("pedir el ahorro a mano apaga el modo gaming", async () => {
  m.toggleGamemode(); await turno()
  forzar(true)
  assert.deepEqual(registro()[0].senales, [15])
})

test("sin gamemoded instalado el botón no hace nada", async () => {
  sistema.programas.delete("gamemoded")
  try {
    const sin = await import("../../../../ags/servicios/energia/gamemode.ts?sin")
    assert.deepEqual([sin.gamemodeAvailable, sin.toggleGamemode(), sin.gamemodeActive.get()], [false, false, false])
    assert.equal(registro().length, 0)
  } finally {
    sistema.programas.add("gamemoded")
  }
})
