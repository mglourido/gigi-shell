// Ajustes > Fecha e idioma: qué se lee del sistema, qué órdenes (algunas con pkexec) se lanzan y
// qué queda en datetime.json.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, ficheros, Gio, GLib, simular, sistema, turno, vencer } from "../../../servicios/energia/_falsos.ts"
import { alCambiarReloj } from "../../../../../ags/servicios/sistema/cambiosReloj.ts"

const RUTA = "/falso/config/gigishell/datetime.json"
simular({
  "gi://GLib": { default: { ...GLib, file_test: (ruta: string) => ficheros.has(ruta), getenv: (v: string) => (v === "LANG" ? "en_US.UTF-8" : null) } },
  "gi://Gio": { default: Gio },
  ags: { createState }, "ags/process": { execAsync },
  "../../../estado/shell": { withPrivilegedPrompt: <T>(f: () => T) => f() },
})
const salidas: [RegExp, string | Error][] = []
sistema.responder = (a) => {
  const orden = a.join(" ")
  const [, r = ""] = salidas.find(([p]) => p.test(orden)) ?? []
  return r instanceof Error ? Promise.reject(r) : r
}
console.error = () => {}
let n = 0
async function cargar(disco?: unknown): Promise<any> {
  ficheros.clear()
  if (disco !== undefined) ficheros.set(RUTA, typeof disco === "string" ? disco : JSON.stringify(disco))
  return import(`../../../../../ags/modulos/ajustes/fecha-idioma/fechaHora.ts?${++n}`)
}
const disco = () => JSON.parse(ficheros.get(RUTA)!)
const ordenes = () => ejecutados.map((a) => a.join(" "))
const esperar = async () => { for (let i = 0; i < 5; i++) await turno() }
const VACIA = { name: "", latitude: null, longitude: null, timezone: "" }
beforeEach(() => { ejecutados.length = 0; salidas.length = 0 })

test("preferencias por defecto y saneadas", async () => {
  for (const c of [undefined, "{a medias"]) {
    assert.deepEqual((await cargar(c)).prefs.get(),
      { autoTimezone: false, locationAllowed: true, source: "auto", locale: "", location: VACIA })
  }
  const m = await cargar({ autoTimezone: "si", source: "otra", locale: " es_ES.UTF-8 ", location: { name: 3, latitude: "1" } })
  assert.deepEqual(m.prefs.get(), { autoTimezone: false, locationAllowed: true, source: "auto", locale: "es_ES.UTF-8", location: VACIA })
})

test("refresh: zona, NTP, geoclue e idioma", async () => {
  const m = await cargar()
  salidas.push([/Timezone/, "Europe/Lisbon\n"], [/NTP/, "yes"], [/command -v geoclue/, "yes"], [/is-enabled/, "masked"])
  await m.refresh()
  assert.deepEqual(m.snapshot.get(),
    { locale: "en_US.UTF-8", timezone: "Europe/Lisbon", ntp: true, geoclueAvailable: true, geoclueBlocked: true })
})

test("refresh sin timedatectl ni geoclue degrada sin fallar", async () => {
  const m = await cargar({ locale: "fr_FR.UTF-8", locationAllowed: false })
  salidas.push([/.*/, new Error("no hay")])
  await m.refresh()
  assert.deepEqual(m.snapshot.get(),
    { locale: "fr_FR.UTF-8", timezone: "", ntp: false, geoclueAvailable: false, geoclueBlocked: true })
})

test("idiomas y zonas: de SUPPORTED y, sin él, de locale -a", async () => {
  const m = await cargar()
  ficheros.set("/usr/share/i18n/SUPPORTED", "es_ES.UTF-8 UTF-8\nen_IN UTF-8\nen_GB.UTF-8 UTF-8\nes_ES.UTF-8 UTF-8\n"
    + "de_DE ISO-8859-1\nca_ES@valencia UTF-8\neo UTF-8\n") // ni otra codificación, ni variantes, ni sin país
  assert.deepEqual(await m.listLocales(), ["en_GB.UTF-8", "en_IN", "es_ES.UTF-8"])
  ficheros.delete("/usr/share/i18n/SUPPORTED")
  salidas.push([/locale -a/, "C\nPOSIX\nes_ES.utf8\nde_DE.utf8\nes_ES\n"], [/list-timezones/, "A/B\n\nC/D\n"])
  assert.deepEqual(await m.listLocales(), ["de_DE.UTF-8", "es_ES.UTF-8"])
  assert.deepEqual(await m.listTimezones(), ["A/B", "C/D"])
})

test("aplicar idioma: solo genera con pkexec el que no está generado", async () => {
  const m = await cargar()
  salidas.push([/locale -a/, "es_ES.utf8"])
  await m.applyLocale("  es_ES.UTF-8 ")
  assert.equal(disco().locale, "es_ES.UTF-8")
  assert.equal(ejecutados.some((a) => a[0] === "pkexec"), false)
  await m.applyLocale("de_DE.UTF-8")
  const orden = ejecutados.find((a) => a[0] === "pkexec")!
  assert.deepEqual(orden.slice(0, 3), ["pkexec", "bash", "-c"])
  assert.match(orden[3], /^L='de_DE\.UTF-8 UTF-8'; .*\/etc\/locale\.gen.*; locale-gen$/s)
  ejecutados.length = 0
  await m.applyLocale("   ")
  assert.deepEqual(ejecutados, [])
})

test("hora, zona y NTP con timedatectl; la hora mal escrita no llega al sistema", async () => {
  let cambios = 0
  alCambiarReloj(() => cambios++)
  const m = await cargar()
  for (const mala of ["ayer", "2026-1-2 03:04", "2026-01-02 03:04; rm"]) await m.setManualTime(mala)
  await m.applyTimezone("  ")
  assert.deepEqual(ejecutados, [])
  assert.equal(cambios, 0)
  await m.setManualTime("2026-01-02 03:04")
  await m.applyTimezone("A/B")
  await m.setNtp(false)
  assert.deepEqual(ordenes().filter((o) => o.startsWith("timedatectl")),
    ["timedatectl set-time 2026-01-02 03:04:00", "timedatectl set-timezone A/B", "timedatectl set-ntp false"])
  assert.equal(cambios, 2)
  await m.setNtp(true)
  assert.equal(cambios, 2, "NTP aún no ha sincronizado")
  vencer()
  assert.equal(cambios, 3)
  salidas.push([/set-time /, new Error("cancelado")])
  await m.setManualTime("2026-01-02 04:00")
  assert.equal(cambios, 3)
  assert.equal(m.busy.get(), false)
})

test("bloquear la ubicación la borra y enmascara geoclue; si no se autoriza, se deshace", async () => {
  const m = await cargar({ source: "manual", location: { name: "Villa", latitude: 1, longitude: 2, timezone: "A/B" } })
  salidas.push([/command -v geoclue/, "yes"])
  await m.refresh()
  await m.setLocationBlocked(true)
  assert.deepEqual([disco().locationAllowed, disco().location], [false, VACIA])
  assert.ok(ordenes().includes("pkexec bash -c systemctl mask --now geoclue.service"))
  salidas.unshift([/unmask/, new Error("cancelado")])
  await m.setLocationBlocked(false)
  assert.equal(disco().locationAllowed, false)
})

test("ubicación automática: se guarda y cambia la zona solo si se pidió", async () => {
  const m = await cargar({ autoTimezone: true })
  await m.refresh()
  salidas.push([/ipapi\.co/, JSON.stringify({ city: "Villa", country_name: "Falsa", latitude: 1.5, longitude: "x", timezone: "A/B" })])
  const datos = await m.refreshAutoLocation()
  assert.deepEqual(datos, { name: "Villa, Falsa", latitude: 1.5, longitude: null, timezone: "A/B" })
  assert.deepEqual(disco().location, datos)
  assert.ok(ordenes().includes("timedatectl set-timezone A/B"))
  salidas[0][1] = "<html>"
  assert.equal(await m.refreshAutoLocation(), null)
  assert.deepEqual(disco().location, datos)
})

test("con la ubicación bloqueada no se consulta la red ni se fija una manual", async () => {
  const m = await cargar({ locationAllowed: false })
  await m.refresh()
  ejecutados.length = 0
  assert.equal(await m.refreshAutoLocation(), null)
  m.setManualLocation({ name: "V", latitude: 0, longitude: 0, timezone: "A/B" })
  assert.deepEqual([ejecutados, ficheros.get(RUTA)], [[], '{"locationAllowed":false}'])
})

test("buscar ciudad codifica la consulta y ubicación manual con zona automática", async () => {
  const m = await cargar()
  assert.deepEqual(await m.searchCity("  "), [])
  salidas.push([/open-meteo/, JSON.stringify({ results: [{ name: "Villa", country: "Falsa", latitude: 1, longitude: 2 }] })])
  const [ciudad] = await m.searchCity("san &; x")
  assert.deepEqual(ciudad, { name: "Villa, Falsa", latitude: 1, longitude: 2, timezone: "" })
  assert.ok(ordenes()[0].includes("name=san%20%26%3B%20x&"))
  m.setAutoTimezone(true)
  m.setManualLocation({ ...ciudad, timezone: "C/D" })
  await esperar()
  assert.deepEqual([disco().source, disco().location.timezone], ["manual", "C/D"])
  assert.ok(ordenes().includes("timedatectl set-timezone C/D"))
})

test("buscar una ciudad con apóstrofo no pasa por el shell", async () => {
  const m = await cargar()
  salidas.push([/open-meteo/, JSON.stringify({ results: [{ name: "L'Aquila", country: "Italia", latitude: 1, longitude: 2 }] })])
  ejecutados.length = 0
  const [ciudad] = await m.searchCity("L'Aquila")
  assert.equal(ciudad.name, "L'Aquila, Italia")
  assert.equal(ejecutados[0][0], "curl")
  assert.equal(new URL(ejecutados[0].at(-1)!).searchParams.get("name"), "L'Aquila")
})

test("al bloquear la ubicación se descarta una respuesta que ya venía de camino", async () => {
  const m = await cargar({ location: { ...VACIA, proveedorFuturo: "dns" }, versionFutura: 2 })
  const responder = sistema.responder
  let completar!: (salida: string) => void
  sistema.responder = (orden) => orden.includes("https://ipapi.co/json/")
    ? new Promise<string>(resolve => { completar = resolve }) : responder(orden)
  try {
    const consulta = m.refreshAutoLocation()
    await m.setLocationBlocked(true)
    completar(JSON.stringify({ city: "Madrid", timezone: "Europe/Madrid" }))
    assert.equal(await consulta, null)
    assert.deepEqual(disco().location, { ...VACIA, proveedorFuturo: "dns" })
    assert.equal(disco().versionFutura, 2)
    assert.equal(disco().locationAllowed, false)
  } finally {
    sistema.responder = responder
  }
})
