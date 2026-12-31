// security.json lo lee gigishell-eventd: si una clave cambia, esa vigilancia deja de poder
// apagarse (o se apaga sola) sin error.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createState, execAsync, ficheros, GLib, simular } from "../../../servicios/energia/_falsos.ts"

const RUTA = "/falso/config/gigishell/security.json"
simular({ "gi://GLib": { default: { ...GLib, file_test: (ruta: string) => ficheros.has(ruta) } },
  "ags/process": { execAsync }, ags: { createState } })
let n = 0
async function cargar(disco?: unknown, meminfo?: string): Promise<any> {
  ficheros.clear()
  if (disco !== undefined) ficheros.set(RUTA, typeof disco === "string" ? disco : JSON.stringify(disco))
  if (meminfo !== undefined) ficheros.set("/proc/meminfo", meminfo)
  return import(`../../../../../ags/servicios/seguridad/preferencias.ts?${++n}`)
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

// [setter, argumentos, clave que cambia, lo demás que arrastra]
const FILAS: [string, unknown[], Record<string, unknown>][] = [
  ...EVENTOS.map((k): [string, unknown[], Record<string, unknown>] => ["setSecurityEnabled", [k, false], { [k]: false }]),
  ["setDlPauseEnabled", ["dlPauseInPowerSave", false], { dlPauseInPowerSave: false }],
  ["setDlPauseEnabled", ["dlPauseOnBattery", true], { dlPauseOnBattery: true }],
  ["setDlPauseEnabled", ["dlPauseWhileGaming", false], { dlPauseWhileGaming: false }],
  ["setClamavAutoUpdatePref", [false], { clamavAutoUpdate: false }],
  ["setDlMaxScanGB", [1], { dlMaxScanGB: 1, dlMaxScanElegido: true }],
  ["setDlRetryEnabled", [false], { dlRetryEnabled: false }],
  ["setDlMaxRetries", [0], { dlMaxRetries: 0 }],
  ["setDlNotifyUnscanned", [false], { dlNotifyUnscanned: false }],
  ["setAvTandasZip", [false], { avTandasZip: false }],
  ["setAvAhorroForzados", [false], { avAhorroForzados: false }],
  ["setDlLinkDownloads", [false], { dlLinkDownloads: false }],
]

test("cada ajuste tiene su fila: un setter o una clave nuevos ponen esto en rojo", async () => {
  const m = await cargar()
  const setters = Object.keys(m).filter((n) => /^set[A-Z]/.test(n))
  assert.deepEqual(setters.filter((n) => !FILAS.some(([s]) => s === n)), [], "setters sin probar")
  const cubiertas = new Set(FILAS.flatMap(([, , cambios]) => Object.keys(cambios)))
  assert.deepEqual(Object.keys(FABRICA).filter((k) => !cubiertas.has(k)), [], "claves sin setter probado")
  assert.deepEqual(Object.keys(guardar(m)).sort(), Object.keys(FABRICA).sort())
})

test("cada setter guarda lo suyo, no toca nada más y se relee igual", async () => {
  for (const [setter, args, cambios] of FILAS) {
    const m = await cargar()
    m[setter](...args)
    const escrito = disco()
    assert.deepEqual(escrito, { ...FABRICA, ...cambios }, `${setter}(${args})`)
    assert.deepEqual(guardar(await cargar(escrito)), escrito, `releer ${setter}(${args})`)
  }
})

test("cada clave con el tipo cambiado vale lo de fábrica, sin arrastrar a las demás", async () => {
  for (const malo of [null, "no", [], {}, -1]) {
    for (const k of Object.keys(FABRICA)) {
      const m = await cargar({ ssh: false, [k]: malo })
      assert.deepEqual(guardar(m), { ...FABRICA, ssh: k === "ssh" }, `${k}=${JSON.stringify(malo)}`)
    }
  }
  for (const entero of ["null", "[]", "7", "\"x\"", ""]) assert.deepEqual(guardar(await cargar(entero)), FABRICA, entero)
})

// eventd ignora en silencio una clave que no conoce: el interruptor dejaría de apagar la vigilancia.
test("eventd entiende las mismas claves que se guardan aquí", () => {
  const rust = (f: string) => readFileSync(new URL(`../../../../../eventd/src/${f}`, import.meta.url), "utf8")
  const claves = [...rust("sistema.rs").match(/pub const CLAVES[^=]*= &\[([^\]]*)\]/)![1].matchAll(/"(\w+)"/g)].map((x) => x[1])
  assert.deepEqual(claves.sort(), [...EVENTOS].sort())
  const descargas = rust("descargas.rs")
  const lee = [...descargas.slice(descargas.indexOf("fn ajustes_de")).split("\n}")[0].matchAll(/"([a-z]+[A-Z]\w*)"/g)].map((x) => x[1])
  assert.ok(lee.length > 8, "cambió la forma de leer los ajustes en eventd")
  assert.deepEqual(lee.filter((k) => !(k in FABRICA)), [])
})


test("cambiar un ajuste existente conserva lo que añadió una versión más nueva de eventd", async () => {
  const m = await cargar({ oomKiller: true, sensorNuevo: { activo: false } })
  m.setSecurityEnabled("oomKiller", false)
  assert.equal(disco().oomKiller, false)
  assert.deepEqual(disco().sensorNuevo, { activo: false })
})
