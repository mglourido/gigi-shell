// security.json lo lee gigishell-eventd: si una clave cambia, esa vigilancia deja de poder
// apagarse (o se apaga sola) sin error.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, ficheros, GLib, simular } from "../../../servicios/energia/_falsos.ts"

const RUTA = "/falso/config/gigishell/security.json"
simular({ "gi://GLib": { default: GLib }, ags: { createState } })
let n = 0
async function cargar(disco?: unknown, meminfo?: string): Promise<any> {
  ficheros.clear()
  if (disco !== undefined) ficheros.set(RUTA, typeof disco === "string" ? disco : JSON.stringify(disco))
  if (meminfo !== undefined) ficheros.set("/proc/meminfo", meminfo)
  return import(`../../../../../ags/modulos/ajustes/seguridad/preferencias.ts?${++n}`)
}
const disco = () => JSON.parse(ficheros.get(RUTA)!)
const guardar = (m: any) => { m.setDlLinkDownloads(m.dlLinkDownloads.get()); return disco() }

const EVENTOS = ["oomKiller", "kernelPanic", "hungTask", "hwErrors", "kernelModules", "cpuThrottling",
  "diskError", "diskHealth", "gpuError", "serviceFailure", "serviceHealth", "sudoAuth", "privEsc",
  "ssh", "appCrash", "fileIntegrity", "downloadScan", "sandboxLaunch"]
const FABRICA = {
  ...Object.fromEntries(EVENTOS.map((k) => [k, true])),
  dlPauseInPowerSave: true, dlPauseOnBattery: false, dlPauseWhileGaming: true,
  dlMaxScanGB: 8, dlMaxScanElegido: false, avTandasZip: true, avAhorroForzados: true,
  clamavAutoUpdate: true, dlRetryEnabled: true, dlMaxRetries: 1, dlNotifyUnscanned: true, dlLinkDownloads: true,
}

test("de fábrica todo vigilado, también con el fichero corrupto", async () => {
  for (const contenido of [undefined, "{a medias"]) {
    const m = await cargar(contenido)
    ficheros.delete(RUTA) // qué hacer con un fichero corrupto al guardar no se fija aquí
    assert.deepEqual(guardar(m), FABRICA)
  }
})

test("lo guardado se respeta clave a clave", async () => {
  const personal = {
    ...Object.fromEntries(Object.entries(FABRICA).map(([k, v]) => [k, typeof v === "boolean" ? !v : v])),
    dlMaxScanGB: 2.5, dlMaxRetries: 0,
  }
  assert.deepEqual(guardar(await cargar(personal)), personal)
})

test("un 1 GB que el usuario no eligió se sustituye; elegido, se respeta", async () => {
  assert.equal((await cargar({ dlMaxScanGB: 1 })).dlMaxScanGB.get(), 8)
  assert.equal((await cargar({ dlMaxScanGB: 1, dlMaxScanElegido: true })).dlMaxScanGB.get(), 1)
})

test("los setters rechazan números imposibles", async () => {
  const m = await cargar()
  m.setDlMaxRetries(-1); m.setDlMaxRetries(1.5)
  assert.equal(ficheros.has(RUTA), false)
  m.setDlMaxScanGB(Number.NaN)
  assert.deepEqual([disco().dlMaxScanGB, disco().dlMaxScanElegido], [8, true])
  m.setSecurityEnabled("ssh", false); m.setDlPauseEnabled("dlPauseOnBattery", true)
  m.setDlMaxRetries(3)
  assert.deepEqual([disco().ssh, disco().dlPauseOnBattery, disco().dlMaxRetries, disco().oomKiller], [false, true, 3, true])
  assert.equal(m.securityEnabled("ssh").get(), false)
})

test("con menos de 1,5 GB no se ofrece el antivirus; si no se sabe, sí", async () => {
  assert.equal((await cargar(undefined, "MemTotal:  1000000 kB\n")).ramSuficienteAntivirus, false)
  assert.equal((await cargar(undefined, "MemTotal:  8000000 kB\n")).ramSuficienteAntivirus, true)
  assert.equal((await cargar()).ramSuficienteAntivirus, true)
})
