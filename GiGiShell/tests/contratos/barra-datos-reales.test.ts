// Lo que la barra lee de ESTA máquina y ningún otro contrato cubre: monitores de Hyprland, los JSON
// que escriben sus monitores de fondo (con el `jq` instalado y el programa tal como está en el
// script), las funciones `GiGiShell.*` que llama y lo que lanza dentro de una línea. Solo lectura.
import { test, type TestContext } from "node:test"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { delimiter, join } from "node:path"
import { execAsync, simular } from "../ags/servicios/energia/_falsos.ts"
import { interpretarActualizaciones } from "../../ags/servicios/sistema/actualizacionesDatos.ts"
import { interpretarCaptura, tooltipCaptura } from "../../ags/servicios/pantalla/capturaDatos.ts"

simular({ "ags/process": { execAsync } })
const { calcularAreaUtil } = await import("../../ags/servicios/escritorios/areaUtilSalida.ts")

const raiz = join(import.meta.dirname, "../..")
const leer = (ruta: string) => readFileSync(join(raiz, ruta), "utf8")
const rompe = (...ficheros: string[]) => `Rompería: ${ficheros.join(", ")}`
const instalado = (programa: string) =>
  (process.env.PATH ?? "").split(delimiter).some((d) => existsSync(join(d, programa)))

/** stdout de una orden que tiene que salir bien; `null` si el programa no está. */
function salida(programa: string, args: string[], entrada?: string): string | null {
  const r = spawnSync(programa, args, { encoding: "utf8", input: entrada, timeout: 20_000 })
  if ((r.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT") return null
  assert.equal(r.status, 0, `\`${programa} ${args[0]}\`: ${r.stderr?.slice(0, 300)}`)
  return r.stdout
}

const fuentesBarra = () => readdirSync(join(raiz, "ags/modulos/barra"), { recursive: true, encoding: "utf8" })
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => [`ags/modulos/barra/${f}`, leer(`ags/modulos/barra/${f}`)] as const)

test("la zona útil de cada monitor real sale dentro de su tamaño", (t: TestContext) => {
  if (!process.env.HYPRLAND_INSTANCE_SIGNATURE) return t.skip("sin sesión de Hyprland")
  const texto = salida("hyprctl", ["-j", "monitors"])
  if (texto === null) return t.skip("sin hyprctl")
  const aviso = rompe("ags/servicios/escritorios/areaUtilSalida.ts")
  for (const monitor of JSON.parse(texto)) {
    assert.ok(Array.isArray(monitor.reserved) && monitor.reserved.length === 4, `reserved. ${aviso}`)
    assert.ok(Number.isInteger(monitor.transform) && monitor.scale > 0, aviso)
    const { ancho, alto, recorte } = calcularAreaUtil(monitor)
    const fisico = monitor.transform % 2 ? [monitor.height, monitor.width] : [monitor.width, monitor.height]
    assert.ok(recorte.every((v: number) => Number.isInteger(v) && v >= 0), `recorte ${recorte}. ${aviso}`)
    assert.deepEqual([ancho + recorte[0] + recorte[2], alto + recorte[1] + recorte[3]], fisico, aviso)
    assert.ok(ancho > fisico[0] / 2 && alto > fisico[1] / 2,
      `los paneles reservan más de media pantalla (${recorte}): ¿cambió el orden o la unidad de reserved? ${aviso}`)
  }
})

test("lo que escribe updates-monitor.sh con este jq se lee entero", (t: TestContext) => {
  const ficheros = ["hypr/scripts/updates-monitor.sh", "ags/servicios/sistema/actualizacionesDatos.ts"]
  const aviso = rompe(...ficheros)
  const programa = /'(def paquetes:[\s\S]*?)' > "\$tmp"/.exec(leer(ficheros[0]))?.[1]
  assert.ok(programa, "el test ya no encuentra el programa jq: actualízalo")
  const lista = salida("pacman", ["-Q"])?.trim().split("\n").slice(0, 3).map((l) => l.split(" "))
  if (!lista) return t.skip("sin pacman")
  const tsv = lista.map(([nombre, version]) => `${nombre}\t${version}\t${version}\n`).join("")
  const args = ["-n", "--arg", "distro", "arch", "--arg", "cmd", "sudo pacman -Syu", "--argjson", "system", "2",
    "--arg", "kernel", tsv, "--arg", "gpu", "", "--arg", "watched", tsv, "--arg", "sample", `${lista[0][0]}\n`, programa]
  const json = salida("jq", args)
  assert.ok(json !== null, `falta jq. ${aviso}`)
  const datos = interpretarActualizaciones(json)
  const esperado = lista.map(([name, version]) => ({ name, from: version, to: version }))
  assert.deepEqual([datos.kernel, datos.gpu, datos.watched], [esperado, [], esperado], aviso)
  assert.deepEqual([datos.system, datos.updateCmd, datos.systemSample], [2, "sudo pacman -Syu", [lista[0][0]]], aviso)
})

test("lo que escribe lib/screencast-estado.sh con este jq se lee entero", () => {
  const ficheros = ["hypr/scripts/lib/screencast-estado.sh", "ags/servicios/pantalla/capturaDatos.ts"]
  const aviso = rompe(...ficheros)
  const programa = /jq -Rs --argjson t "\$\(date \+%s\)" '([\s\S]*?)' > "\$temporal"/.exec(leer(ficheros[0]))?.[1]
  assert.ok(programa, "el test ya no encuentra el programa jq: actualízalo")
  const app = readFileSync("/proc/self/comm", "utf8").trim()
  const json = salida("jq", ["-Rs", "--argjson", "t", "1", programa], `share\t${app}\nrecord\t${app}\n`)
  assert.ok(json !== null, `falta jq. ${aviso}`)
  const datos = interpretarCaptura(json)
  assert.deepEqual(datos, { active: true, sources: [{ kind: "share", app }, { kind: "record", app }] }, aviso)
  assert.equal(tooltipCaptura(datos).split("\n").length, 2, aviso)
})

test("los JSON que hay ahora mismo en ~/.config/gigishell no pierden nada al leerse", (t: TestContext) => {
  const ruta = (nombre: string) => join(homedir(), ".config/gigishell", nombre)
  const presentes = ["updates.json", "screencast.json"].filter((n) => existsSync(ruta(n)))
  if (!presentes.length) return t.skip("los monitores aún no han escrito nada")
  if (presentes.includes("updates.json")) {
    const crudo = JSON.parse(readFileSync(ruta("updates.json"), "utf8"))
    const datos = interpretarActualizaciones(JSON.stringify(crudo))
    // Sin volcar en el fallo qué paquetes hay pendientes en esta máquina.
    for (const clave of ["kernel", "gpu", "watched", "systemSample"] as const) {
      assert.equal(datos[clave].length, crudo[clave]?.length, `updates.json: ${clave}`)
    }
    assert.ok(datos.system === crudo.system && datos.updateCmd === crudo.updateCmd, "updates.json: system/updateCmd")
  }
  if (presentes.includes("screencast.json")) {
    const crudo = JSON.parse(readFileSync(ruta("screencast.json"), "utf8"))
    const datos = interpretarCaptura(JSON.stringify(crudo))
    assert.ok(datos.sources.length === crudo.sources?.length && datos.active === crudo.active, "screencast.json")
  }
})

test("las funciones GiGiShell.* que llama la barra existen en la config de Hyprland", () => {
  const lua = readdirSync(join(raiz, "hypr/gigishell"), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".lua") && !f.endsWith(".test.lua"))
    .map((f) => leer(`hypr/gigishell/${f}`)).join("\n")
  // Servicios que llaman por la barra. El de capturas añade el prefijo al agrupar las llamadas.
  const servicios = ["ags/servicios/escritorios/repintadoCapturas.ts", "ags/servicios/ventanas/acciones.ts"]
  const llamadas = [...fuentesBarra(), ...servicios.map((f) => [f, leer(f)])].flatMap(([fichero, texto]) =>
    [...texto.matchAll(/(?:GiGiShell\.|encolar\([`"])([a-z_]+)\(/g)].map((c) => [c[1], fichero]))
  assert.ok(llamadas.length >= 3, "el test ya no encuentra las llamadas: actualízalo")
  for (const [nombre, fichero] of llamadas) {
    assert.match(lua, new RegExp(`function GiGiShell\\.${nombre}\\b|GiGiShell\\.${nombre}\\s*=`),
      `hypr/gigishell ya no define GiGiShell.${nombre}: la llamada falla en silencio. ${rompe(fichero)}`)
  }
})

test("lo que la barra lanza dentro de una línea de orden está instalado", () => {
  // Las llamadas con lista de argumentos ya las cubre `paquetes.test.py`; el programa que va detrás
  // de `-e`, no.
  const monitor = "ags/servicios/sistema/monitorRecursos.ts"
  const lanzados = [...fuentesBarra(), [monitor, leer(monitor)]].flatMap(([fichero, texto]) =>
    [...texto.matchAll(/"-e", "([\w.-]+)"/g)].map(([, programa]) => [programa, fichero]))
  assert.ok(lanzados.some(([p]) => p === "btop"), "el test ya no encuentra el clic de CPU/RAM: actualízalo")
  for (const [programa, fichero] of lanzados) {
    assert.ok(instalado(programa), `falta \`${programa}\` (bash ~/GiGiShell/install.sh). ${rompe(fichero)}`)
  }
})
