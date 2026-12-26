// Wake up: wakeup.json es el contrato con hypr/scripts/idle-action.sh. Un `active:true` que
// sobreviva veta la suspensión sin interfaz que lo enseñe.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ficheros, GLib, relojes, simular, turno, vencer } from "./_falsos.ts"
import * as Gio from "../../_procesos.ts"

const ESTADO = "/falso/config/gigishell/wakeup.json"
const OPCIONES = "/falso/config/gigishell/wakeup-opciones.json"
const bloqueos: boolean[] = []
let negar: () => void = () => {}
let hypridle = 0
const despertares: (() => void)[] = []
const esperas: number[] = []
simular({
  "gi://GLib": { default: { ...GLib, timeout_add_seconds: (p: number, s: number, fn: () => unknown) => {
    esperas.push(s); return GLib.timeout_add_seconds(p, s, fn)
  } } },
  "gi://Gio": { default: { ...Gio, Credentials: class { get_unix_pid() { return 77 } } } },
  ags: { createState },
  "../pantalla/reinicioHypridle": { reiniciarHypridle: () => { hypridle++; return Promise.resolve() } },
  "../sistema/reanudacion": { alReanudar: (f: () => void) => despertares.push(f) },
  "./inhibidorApagado": { fijarInhibidorApagado: (v: boolean, f: () => void) => { bloqueos.push(v); negar = f } },
})
let ahora = 1000
Date.now = () => ahora * 1000
ficheros.set(OPCIONES, "{roto")
const m = await import("../../../../ags/servicios/energia/mantenerDespierto.ts")
const estado = () => JSON.parse(ficheros.get(ESTADO)!)
const avisos = () => Gio.procesos.argv().filter((a) => a[0] === "notify-send")

beforeEach(async () => {
  m.fijarMantenerDespiertoActivo(false)
  m.fijarMinutosMantenerDespierto("")
  m.fijarMantenerPantallaActiva(false)
  m.fijarBloquearApagado(false)
  await turno()
  ahora = 1000; hypridle = 0
  bloqueos.length = 0; esperas.length = 0; relojes.clear(); Gio.procesos.vaciar()
})

test("unas opciones rotas no meten a nadie en suspensión falsa", () => {
  assert.equal(m.suspensionFalsaAlVencer.get(), false)
})

test("arrancar el shell anula cualquier veto heredado", () => {
  ficheros.set(ESTADO, '{"active":true,"until":null,"screen":true,"pid":1}')
  m.inicializarMantenerDespierto()
  assert.deepEqual(estado(), { active: false, until: null, screen: false, pid: 77 })
})

test("activar sin plazo y con plazo escribe el contrato del script", () => {
  m.fijarMantenerDespiertoActivo(true)
  assert.deepEqual(estado(), { active: true, until: null, screen: false, pid: 77 })
  assert.equal(relojes.size, 0)
  m.fijarMinutosMantenerDespierto(" 30 ")
  assert.deepEqual(estado(), { active: true, until: 2800, screen: false, pid: 77 })
  assert.equal(m.tiempoRestanteMantenerDespierto.get(), 1800)
  m.fijarMantenerPantallaActiva(true)
  assert.deepEqual([estado().screen, estado().active], [true, true])
  m.fijarMinutosMantenerDespierto("abc")
  assert.deepEqual([estado().until, m.tiempoRestanteMantenerDespierto.get(), relojes.size], [null, null, 0])
})

test("apagarlo a mano suelta el veto y reinicia hypridle, sin aviso de fin", () => {
  m.fijarMantenerDespiertoActivo(true)
  m.fijarMantenerDespiertoActivo(false)
  m.fijarMantenerDespiertoActivo(false)
  assert.deepEqual([estado().active, hypridle, avisos().length], [false, 1, 0])
})

test("al vencer el plazo se apaga solo y avisa, también si venció durmiendo", () => {
  m.fijarMinutosMantenerDespierto("1")
  m.fijarMantenerDespiertoActivo(true)
  ahora += 60
  vencer()
  assert.deepEqual([m.mantenerDespiertoActivo.get(), estado().active], [false, false])
  assert.ok(avisos()[0].includes("string:x-gigishell-event:energia.wake-up-fin"))
  m.fijarMantenerDespiertoActivo(true)
  ahora += 500 // la espera monotónica no ha sonado; vuelve de suspender
  despertares.forEach((f) => f())
  assert.equal(m.mantenerDespiertoActivo.get(), false)
  assert.equal(avisos().length, 2)
  assert.equal(despertares.length, 1)
})

test("solo despierta cada segundo mientras alguien mira los segundos", () => {
  m.fijarMinutosMantenerDespierto("10")
  m.fijarMantenerDespiertoActivo(true)
  assert.equal(esperas.at(-1), 60)
  const soltar = m.pedirSegundosMantenerDespierto()
  assert.equal(esperas.at(-1), 1)
  soltar(); soltar()
  ahora += 1; vencer()
  assert.equal(esperas.at(-1), 60)
  ahora += 580; vencer()
  assert.equal(esperas.at(-1), 19, "la última espera es lo que falta")
})

test("bloquear apagado solo con el Wake up puesto; si logind lo niega, se desmarca y avisa", () => {
  m.fijarBloquearApagado(true)
  assert.equal(bloqueos.at(-1), false)
  m.fijarMantenerDespiertoActivo(true)
  assert.equal(bloqueos.at(-1), true)
  m.fijarMantenerDespiertoActivo(false)
  assert.equal(bloqueos.at(-1), false)
  m.fijarMantenerDespiertoActivo(true)
  negar()
  assert.equal(m.bloquearApagado.get(), false)
  assert.ok(avisos()[0].includes("string:x-gigishell-event:energia.apagado-bloqueado"))
})

test("la opción de entrar en suspensión falsa se persiste en su propio fichero", () => {
  m.fijarSuspensionFalsaAlVencer(true)
  assert.deepEqual(JSON.parse(ficheros.get(OPCIONES)!), { suspensionFalsaAlVencer: true })
})
