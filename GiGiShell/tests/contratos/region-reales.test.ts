// Ajustes > Fecha e idioma con el sistema REAL: el catálogo de glibc, las zonas de systemd y el
// /etc/locale.gen de este equipo (sobre una copia; `locale-gen` no se ejecuta). Un formato nuevo se
// vería como una lista vacía o un idioma elegido que nunca se genera.
import { test, type TestContext } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, chmodSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createState, ejecutados, execAsync, ficheros, Gio, GLib, simular, sistema } from "../ags/servicios/energia/_falsos.ts"

const CATALOGO = "/usr/share/i18n/SUPPORTED"
const LOCALE_GEN = "/etc/locale.gen"
const rompe = "Rompería: ags/modulos/ajustes/fecha-idioma/fechaHora.ts"

simular({
  "gi://GLib": { default: { ...GLib, getenv: (v: string) => process.env[v] ?? null } },
  "gi://Gio": { default: Gio },
  ags: { createState }, "ags/process": { execAsync },
  "../../../estado/shell": { withPrivilegedPrompt: <T>(f: () => T) => f() },
})
if (existsSync(CATALOGO)) ficheros.set(CATALOGO, readFileSync(CATALOGO, "utf8"))
// Las consultas van de verdad; lo que pide contraseña solo se anota.
sistema.responder = (a) => {
  if (a[0] === "pkexec") return ""
  assert.deepEqual(a.slice(0, 2), ["bash", "-c"], "orden inesperada: no se ejecuta")
  return execFileSync("bash", ["-c", a[2]], { encoding: "utf8", env: { ...process.env, LC_ALL: "C" } })
}
const m = await import("../../ags/modulos/ajustes/fecha-idioma/fechaHora.ts")
const { nombreLocale } = await import("../../ags/modulos/ajustes/fecha-idioma/nombresLocales.ts")

const normal = (s: string) => s.trim().toLowerCase().replace("utf-8", "utf8")
const generados = () => execFileSync("locale", ["-a"], { encoding: "utf8" }).split("\n").map(normal)

test("los idiomas que se ofrecen salen del catálogo de glibc e incluyen los ya generados", async (t: TestContext) => {
  if (!existsSync(CATALOGO)) return t.skip("sin catálogo de locales")
  const lista = await m.listLocales()
  assert.ok(lista.length > 100, `solo ${lista.length} idiomas: ¿cambió el formato de ${CATALOGO}? ${rompe}`)
  const ofrecidos = new Set(lista.map(normal))
  const actual = normal(process.env.LANG ?? "")
  if (/^[a-z]{2,3}_[a-z]{2}\.utf8$/.test(actual)) assert.ok(ofrecidos.has(actual), `falta el idioma de la sesión (${actual}). ${rompe}`)
})

test("se ofrece cada idioma UTF-8 con país, lleve o no el sufijo, y ninguno de otra codificación", async (t: TestContext) => {
  if (!existsSync(CATALOGO)) return t.skip("sin catálogo de locales")
  const catalogo = readFileSync(CATALOGO, "utf8").split("\n").map((l) => l.trim())
  const lista: string[] = await m.listLocales()
  for (const n of lista) assert.ok(catalogo.includes(`${n} UTF-8`), `${n} no es UTF-8 en el catálogo. ${rompe}`)
  for (const n of ["en_IN", "ar_IN", "es_ES.UTF-8"]) assert.ok(!catalogo.includes(`${n} UTF-8`) || lista.includes(n), `falta ${n}. ${rompe}`)
})

test("cada idioma ofrecido tiene un nombre propio: ni el código ni dos iguales", async (t: TestContext) => {
  if (!existsSync(CATALOGO)) return t.skip("sin catálogo de locales")
  const lista: string[] = await m.listLocales()
  const sinNombre = lista.filter((n) => nombreLocale(n).toLowerCase().startsWith(`${n.split("_")[0]} (`))
  assert.deepEqual(sinNombre, [], "añádelos a `nombresPorCodigo` en ags/textos/ajustes/fecha-idioma.json")
  const vistos = new Map<string, string>()
  const repetidos = lista.flatMap((n) => {
    const otro = vistos.get(nombreLocale(n))
    vistos.set(nombreLocale(n), n)
    return otro ? [`${otro} y ${n}: ${nombreLocale(n)}`] : []
  })
  assert.deepEqual(repetidos, [], "dos idiomas con el mismo nombre no se distinguen en la lista")
})

test("GJS, que es quien ejecuta el shell, sabe nombrar idiomas en español", (t: TestContext) => {
  let salida: string
  try {
    salida = execFileSync("gjs", ["-c", 'print(new Intl.DisplayNames(["es"], { type: "language" }).of("mt"))'], { encoding: "utf8" })
  } catch (e: any) {
    if (e.code === "ENOENT") return t.skip("sin gjs")
    throw e
  }
  assert.equal(salida.trim(), "maltés", "GJS se ha quedado sin datos ICU del español")
})

test("un idioma sin sufijo ya generado se reconoce y no vuelve a pedir la contraseña", async (t: TestContext) => {
  // `localedef` puede estar instalado sin las fuentes de locales de glibc. Sin ambas no se puede
  // construir el fixture aislado, así que este contrato del sistema real no es ejecutable aquí.
  if (!existsSync("/usr/share/i18n/locales/en_IN") || !existsSync("/usr/share/i18n/charmaps/UTF-8.gz")) {
    return t.skip("sin fuentes de locales de glibc para localedef")
  }
  const dir = mkdtempSync(join(tmpdir(), "locale-"))
  const real = sistema.responder
  try {
    mkdirSync(join(dir, "usr/lib/locale"), { recursive: true })
    execFileSync("localedef", [`--prefix=${dir}`, "-i", "en_IN", "-f", "UTF-8", "en_IN"], { stdio: "ignore" })
    const archivo = execFileSync("localedef", [`--prefix=${dir}`, "--list-archive"], { encoding: "utf8" })
    sistema.responder = (a) => (a[2]?.startsWith("locale -a") ? archivo : "")
    ejecutados.length = 0
    await m.applyLocale("en_IN")
    assert.ok(!ejecutados.some((a) => a[0] === "pkexec"), `generado figura como ${archivo.trim()} y se pide otra vez. ${rompe}`)
  } catch (e: any) {
    if (e.code === "ENOENT") return t.skip("sin localedef")
    throw e
  } finally {
    sistema.responder = real
    rmSync(dir, { recursive: true, force: true })
  }
})

test("las zonas horarias incluyen la de este equipo", async (t: TestContext) => {
  let actual = ""
  try {
    actual = execFileSync("timedatectl", ["show", "-p", "Timezone", "--value"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()
  } catch { return t.skip("sin timedatectl") }
  const zonas = await m.listTimezones()
  assert.ok(zonas.length > 300, `solo ${zonas.length} zonas. ${rompe}`)
  if (actual && actual !== "UTC") assert.ok(zonas.includes(actual), `la zona actual (${actual}) no está en la lista. ${rompe}`)
})

for (const [forma, con] of [["con sufijo", true], ["sin sufijo", false]] as const) {
  test(`el guion que genera un idioma ${forma} deja su línea activa en tu locale.gen (sobre una copia)`, async (t: TestContext) => {
    if (!existsSync(CATALOGO) || !existsSync(LOCALE_GEN)) return t.skip("sin locale.gen")
    const ya = new Set(generados())
    const elegido = (await m.listLocales()).find((l: string) => l.includes(".") === con && !ya.has(normal(l)))
    if (!elegido) return t.skip("todos los idiomas están generados")
    ejecutados.length = 0
    await m.applyLocale(elegido)
    const orden = ejecutados.find((a) => a[0] === "pkexec")
    assert.ok(orden, `${elegido} no está generado y no se pide generarlo. ${rompe}`)

    const dir = mkdtempSync(join(tmpdir(), "idioma-"))
    try {
      const copia = join(dir, "locale.gen")
      writeFileSync(copia, readFileSync(LOCALE_GEN))
      writeFileSync(join(dir, "locale-gen"), `#!/bin/sh\necho hecho > '${join(dir, "generado")}'\n`)
      chmodSync(join(dir, "locale-gen"), 0o755)
      assert.ok(orden[3].includes(LOCALE_GEN), rompe)
      execFileSync("bash", ["--norc", "-c", orden[3].replaceAll(LOCALE_GEN, copia)],
        { env: { PATH: `${dir}:/usr/bin` } })
      const activas = readFileSync(copia, "utf8").split("\n").filter((l) => !l.startsWith("#")).map((l) => l.trim())
      assert.ok(activas.includes(`${elegido} UTF-8`), `la línea de ${elegido} no quedó activa. ${rompe}`)
      assert.ok(readFileSync(CATALOGO, "utf8").split("\n").map((l) => l.trim()).includes(`${elegido} UTF-8`),
        `locale-gen no conoce «${elegido} UTF-8». ${rompe}`)
      assert.ok(existsSync(join(dir, "generado")), "no llega a llamar a locale-gen")
      // Las líneas del locale.gen de glibc acaban en espacios: hay que descomentar esa, no añadir otra.
      const lineas = readFileSync(copia, "utf8").split("\n").filter((l) => l.replace(/^#/, "").trimEnd() === `${elegido} UTF-8`)
      assert.equal(lineas.length, 1, `la línea de ${elegido} quedó repetida en locale.gen`)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
}
