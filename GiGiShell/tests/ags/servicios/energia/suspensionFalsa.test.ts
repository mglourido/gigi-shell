// La secuencia de la suspensión falsa. Si se queda puesta, el equipo no vuelve a suspenderse y se
// queda con apps congeladas y aparatos apagados; si el JSON cambia de forma, idle-action.sh deja
// de vetar (o no deja de hacerlo nunca).
import { after, beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import {
  consolaAislada, createState, directorio, ejecutados, execAsync, ficheros, Gio, GLib, simular, turno, vencer,
} from "./_falsos.ts"

const ESTADO = "/falso/config/gigishell/suspension-falsa.json"
const [sfBloquear, bloquear] = createState(true)
const [sfMinutosSuspensionReal, minutos] = createState(0)
const [sfSustituirReal, sustituir] = createState(false)
const [mantenerDespiertoActivo, despierto] = createState(false)
const registro: string[] = []
const motivos: boolean[] = []
let atasco: Promise<void> | null = null
const efector = (nombre: string) => ({
  nombre,
  aplicar: async () => { if (atasco) await atasco; registro.push(`+${nombre}`) },
  restaurar: () => { registro.push(`-${nombre}`) },
})

/** El hyprlock que lanza bloquear.sh: `desbloquear()` es su salida. */
let alSalirHyprlock: (() => void) | null = null
const bloqueado = (v: boolean) => { if (v) ficheros.set("/proc/42/comm", "hyprlock\n"); else ficheros.delete("/proc/42/comm") }
const desbloquear = () => { bloqueado(false); alSalirHyprlock?.() }

simular({
  "gi://GLib": { default: GLib },
  "gi://Gio": {
    default: {
      ...Gio,
      File: { new_for_path: (r: string) => ({ enumerate_children: () => directorio(r) }) },
      Credentials: class { get_unix_pid() { return process.pid } },
      SubprocessFlags: { NONE: 0 },
      Subprocess: {
        new: () => {
          bloqueado(true)
          return { wait_async: (_c: unknown, fn: any) => { alSalirHyprlock = () => fn(null, null) }, wait_finish: () => {} }
        },
      },
    },
  },
  ags: { createState },
  "ags/process": { execAsync },
  "./powerState": { fijarMotivoSuspensionFalsa: (v: boolean) => { motivos.push(v) }, sfBloquear, sfMinutosSuspensionReal, sfSustituirReal },
  "./mantenerDespierto": { mantenerDespiertoActivo },
  "../pantalla/reinicioHypridle": { reiniciarHypridle: () => Promise.resolve() },
  "./suspensionFalsa/efectores": { EFECTORES: [efector("a"), efector("b")] },
  "../../estado/shell": { closeAllPanels: () => {} },
})
const sf = await import("../../../../ags/servicios/energia/suspensionFalsa.ts")

let ahora = 1_000_000
Date.now = () => ahora * 1000

const estado = () => JSON.parse(ficheros.get(ESTADO)!)
const ordenes = () => ejecutados.map((a) => a.join(" ").replace(/^.*idle-action\.sh/, "idle-action"))
const reposar = async () => { for (let i = 0; i < 5; i++) await turno() }

beforeEach(async () => {
  atasco = null
  await sf.salirSuspensionFalsa()
  bloquear(true); minutos(0); sustituir(false); despierto(false)
  bloqueado(false); alSalirHyprlock = null
  registro.length = 0; ejecutados.length = 0
})

test("arrancar AGS deja el estado apagado aunque el fichero dijera otra cosa", () => {
  ficheros.set(ESTADO, '{"active":true,"until":null,"pid":1}')
  sf.initSuspensionFalsa()
  assert.equal(estado().active, false)
  assert.deepEqual(registro, ["-b", "-a"])
})

test("entrar apaga y aplica; desbloquear restaura en orden inverso y enciende", async () => {
  await sf.entrarSuspensionFalsa()
  assert.deepEqual(estado(), { active: true, until: null, pid: process.pid, thenSuspend: false, substitute: false })
  assert.deepEqual(registro, ["+a", "+b"])
  desbloquear()
  await reposar()
  assert.equal(estado().active, false)
  assert.deepEqual(registro, ["+a", "+b", "-b", "-a"])
  assert.deepEqual(ordenes(), ["idle-action dpms-off", "idle-action dpms-on"])
})

test("desbloquear mientras aún se está entrando no deja la suspensión falsa puesta", async () => {
  let soltar!: () => void
  atasco = new Promise((r) => { soltar = r })
  const entrada = sf.entrarSuspensionFalsa()
  desbloquear()
  soltar()
  await entrada
  await reposar()
  assert.equal(sf.suspensionFalsaActiva.get(), false)
  assert.equal(estado().active, false)
  assert.deepEqual(registro, ["+a", "+b", "-b", "-a"])
})

test("lo mismo con hyprlock ya puesto, donde la salida llega por sondeo", async () => {
  bloqueado(true)
  let soltar!: () => void
  atasco = new Promise((r) => { soltar = r })
  const entrada = sf.entrarSuspensionFalsa()
  bloqueado(false)
  vencer()
  soltar()
  await entrada
  await reposar()
  assert.equal(sf.suspensionFalsaActiva.get(), false)
})

test("el plazo sale de la suspensión falsa y solo entonces suspende de verdad", async () => {
  bloquear(false); minutos(2)
  await sf.entrarSuspensionFalsa()
  assert.equal(estado().until, ahora + 120)
  ahora += 119; vencer(); await reposar()
  assert.equal(sf.suspensionFalsaActiva.get(), true)
  ahora += 1; vencer(); await reposar()
  assert.equal(sf.suspensionFalsaActiva.get(), false)
  assert.equal(ordenes().at(-1), "systemctl suspend")
  assert.ok(registro.includes("-a"), "restaura antes de suspender")
})

test("Wake up suprime el plazo y al apagarlo cuenta desde cero", async () => {
  bloquear(false); despierto(true); minutos(1)
  await sf.entrarSuspensionFalsa()
  assert.equal(estado().until, null)
  assert.equal(sf.plazoSuprimidoPorWakeUp.get(), true)
  ahora += 600; vencer(); await reposar()
  assert.equal(sf.suspensionFalsaActiva.get(), true)
  despierto(false)
  assert.equal(estado().until, ahora + 60)
})

test("sustituyendo a la suspensión real no hay plazo que acabe suspendiendo", async () => {
  bloquear(false); sustituir(true); minutos(1)
  await sf.entrarSuspensionFalsa()
  ahora += 600; vencer(); await reposar()
  assert.equal(estado().substitute, true)
  assert.equal(estado().until, null)
  assert.ok(!ordenes().includes("systemctl suspend"))
})

test("entrar dos veces no aplica dos veces, y el resto del shell se entera al entrar y al salir", async () => {
  bloquear(false)
  motivos.length = 0
  await sf.entrarSuspensionFalsa()
  await sf.entrarSuspensionFalsa()
  assert.deepEqual(registro, ["+a", "+b"])
  assert.deepEqual(motivos, [true])
  await sf.salirSuspensionFalsa()
  await sf.salirSuspensionFalsa()
  assert.deepEqual(registro, ["+a", "+b", "-b", "-a"])
  assert.deepEqual(motivos, [true, false])
  assert.equal(sf.plazoSuprimidoPorWakeUp.get(), false)
})

test("la cuenta atrás despierta en los cambios de minuto y al final cada segundo", async () => {
  const esperas: number[] = []
  const real = GLib.timeout_add_seconds
  GLib.timeout_add_seconds = (p: number, s: number, fn: () => unknown) => (esperas.push(s), real(p, s, fn))
  try {
    bloquear(false); minutos(5)
    await sf.entrarSuspensionFalsa()
    for (const salto of [60, 150, 0]) { ahora += salto || 1; vencer(); await reposar() }
    // 300 s: al minuto; 240 s: al minuto; 90 s y menos: cada segundo.
    assert.deepEqual(esperas, [60, 60, 1, 1])
    await sf.salirSuspensionFalsa()
    esperas.length = 0; minutos(2)
    await sf.entrarSuspensionFalsa()
    assert.deepEqual(esperas, [30], "nunca más allá del tramo fino")
  } finally {
    GLib.timeout_add_seconds = real
  }
})

// ── El contrato con idle-action.sh ────────────────────────────────────────────
const consola = consolaAislada(["jq", "date"])
after(consola.borrar)

function inactividad(): string {
  consola.escribir("gigishell/suspension-falsa.json", ficheros.get(ESTADO)!)
  consola.anotar("systemctl")
  return consola.ejecutar("hypr/scripts/idle-action.sh", "suspend").ordenes
}

test("idle-action.sh entiende lo que se escribe: veta puesta y sustituyendo, no apagada", { skip: consola.faltan.includes("jq") }, async () => {
  bloquear(false)
  await sf.entrarSuspensionFalsa()
  assert.equal(inactividad(), "")
  await sf.salirSuspensionFalsa()
  assert.equal(inactividad(), "systemctl suspend")
  sustituir(true)
  assert.equal(inactividad(), "")
})
