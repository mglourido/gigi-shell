// Los tiempos cortos del modo ahorro pisan inactividad.json. Lo que deja el equipo mal: quedarse
// con ellos para siempre (AGS muerto) o perder los del usuario al salir.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, ficheros, GLib, simular, vencer } from "../energia/_falsos.ts"

const DIR = "/falso/config/gigishell"
const CONFIG = `${DIR}/inactividad.json`, APUNTE = `${DIR}/inactividad-normal.json`
const leer = (r: string) => JSON.parse(ficheros.get(r)!)

const [powerSaveActive, ahorro] = createState(false)
const [idleOverrideInPowerSave] = createState(true)
const [idleDpmsAhorro, dpmsAhorro] = createState({ min: 2, on: true })
const [idleLockAhorro] = createState({ min: 3, on: false })
const [idleSuspendAhorro] = createState({ min: 5, on: true })
let reinicios = 0

simular({
  "gi://GLib": { default: { ...GLib, unlink: (r: string) => { ficheros.delete(r) } } },
  "./reinicioHypridle": { reiniciarHypridle: async () => { reinicios++ } },
  "../energia/hibernacion": {
    leerHibernacion: () => ({ enabled: true, totalSeconds: 9000 }),
    aplicarHibernacion: (_a: unknown, suspension: { timeout: number }) => ({ timeout: suspension.timeout + 1, enabled: false }),
  },
  "../energia/powerState": {
    powerSaveActive, idleOverrideInPowerSave, idleDpmsAhorro, idleLockAhorro, idleSuspendAhorro,
  },
})
const s = await import("../../../../ags/servicios/pantalla/inactividadAhorro.ts")

const usuario = {
  dpms: { timeout: 900, enabled: true }, lock: { timeout: 1000, enabled: true },
  suspend: { timeout: 3000, enabled: false }, bloqueoAlSuspender: true,
}
const tiempos = (c: any) => [c.dpms.timeout, c.lock.enabled, c.suspend.timeout, c.suspend.enabled]

test("al arrancar sin ahorro recupera los tiempos que dejó pisados un AGS muerto", () => {
  ficheros.set(CONFIG, JSON.stringify({ ...usuario, dpms: { timeout: 60, enabled: true } }))
  ficheros.set(APUNTE, JSON.stringify({ dpms: usuario.dpms, lock: usuario.lock, suspend: usuario.suspend }))
  s.initInactividadAhorro()
  assert.deepEqual(tiempos(leer(CONFIG)), [900, true, 3000, false])
  assert.equal(leer(CONFIG).bloqueoAlSuspender, true)
  assert.equal(ficheros.has(APUNTE), false)
})

test("entrar en ahorro aparta los del usuario antes de pisarlos, con la hibernación recalculada", () => {
  ahorro(true)
  assert.deepEqual(tiempos(leer(CONFIG)), [120, false, 300, true])
  assert.equal(leer(CONFIG).hibernate.timeout, 301)
  assert.deepEqual(leer(APUNTE).dpms, usuario.dpms)
  assert.equal(s.leerInactividadGeneral().dpms.timeout, 900, "Ajustes enseña los generales")
})

test("editar un tiempo del ahorro no convierte los del ahorro en generales", () => {
  dpmsAhorro({ min: 1, on: true })
  vencer()
  assert.equal(leer(CONFIG).dpms.timeout, 60)
  assert.equal(leer(APUNTE).dpms.timeout, 900)
})

test("guardar en Ajustes durante el ahorro va al apunte y se ve al salir", () => {
  s.guardarInactividadGeneral({ ...usuario, dpms: { timeout: 1200, enabled: true } }, false)
  assert.equal(leer(CONFIG).dpms.timeout, 60)
  assert.equal(leer(CONFIG).bloqueoAlSuspender, false, "el bloqueo al suspender no se aparta")
  const antes = reinicios
  ahorro(false)
  assert.equal(leer(CONFIG).dpms.timeout, 1200)
  assert.ok(reinicios > antes, "hypridle se rearma")
  assert.equal(ficheros.has(APUNTE), false)
})

test("un apunte o un inactividad.json corruptos no rompen el ciclo", () => {
  ficheros.set(APUNTE, "{roto")
  ficheros.set(CONFIG, "{roto")
  assert.equal(s.overrideInactividadActivo(), false)
  ahorro(true)
  assert.equal(leer(APUNTE).dpms.timeout, 600, "se apartan los de fábrica, que son los que usaba hypridle")
  ahorro(false)
  assert.equal(leer(CONFIG).dpms.timeout, 600)
})
