// El buscador entero (`resolveSearch` con sus cuatro handlers) sobre catálogo, índice de ficheros,
// atajos y carpetas inventados: nada toca el disco ni lanza nada.
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular, GLib } from "../../../servicios/energia/_falsos.ts"

const app = (name: string, id: string, commandline = name.toLowerCase()) => ({
  get_name: () => name, get_id: () => id, get_executable: () => commandline.split(" ")[0],
  get_commandline: () => commandline, get_description: () => null, get_icon: () => null,
})
let catalogo = [app("Firefox", "firefox.desktop", "firefox %u"), app("Ajedrez", "org.ejemplo.Ajedrez.desktop")]
let ficheros: any[] = []
let listados: Record<string, any> = {}
const lanzados: unknown[][] = []

const fichero = (ruta: string, ejecutable = false, mtime = 0) => {
  const nombre = ruta.split("/").pop()!
  const punto = nombre.lastIndexOf(".")
  return { ruta, ejecutable, mtime, nombreBusqueda: (punto > 0 ? nombre.slice(0, punto) : nombre).toLowerCase() }
}

simular({
  "gi://GLib": { default: GLib },
  "../../data/launch": { launchApp: (...a: unknown[]) => { lanzados.push(a) } },
  "../../../../servicios/aplicaciones/catalogoInstaladas": { getAppInfos: () => catalogo },
  "../../../../servicios/escritorios/keybinds": {
    getKeybinds: () => [{ name: "Audio", binds: [{ binding: "Super+V", description: "Abrir portapapeles" }] }],
  },
  "../../data/ejecutables": {
    ejecutablesIndexados: (ext: string | null) => ficheros.filter(f => ext === null || f.ruta.endsWith(`.${ext}`)),
    comandoDe: (ruta: string) => `abrir ${ruta}`,
    lanzarEjecutable: () => {},
  },
  "../../data/rutas": {
    listarCarpeta: (c: string) => listados[c] ?? { estado: "no-existe" },
    entrarEnCarpeta: () => {},
    abrirEnExplorador: () => {},
  },
  "../../../../utilidades/iconoFichero": { iconoFichero: () => null },
})

const { resolveSearch } = await import("../../../../../ags/modulos/orion/search/index.ts")
const titulos = (q: string, seccion = "inicio" as const) => resolveSearch(q, seccion).results.map(r => r.title)

test("abrir una app desde el buscador quita los %u y deja identidad para el historial", () => {
  const [r] = resolveSearch("fire", "inicio").results
  assert.equal(r.title, "Firefox")
  r.action()
  assert.deepEqual(lanzados.pop(), ["firefox", { id: "firefox.desktop", nombre: "Firefox", icono: "" }])
})

test("con extensión mandan los ficheros; las apps con punto en el id siguen saliendo", () => {
  ficheros = [fichero("/falso/casa/ajedrez.jar", false, 1), fichero("/falso/casa/otro.jar", false, 2)]
  assert.deepEqual(titulos("ajedrez.jar"), ["ajedrez.jar", "Ajedrez"])
  // Solo la extensión: todos los de ese tipo, los recientes primero y sin catálogo de apps.
  assert.deepEqual(titulos(".jar"), ["otro.jar", "ajedrez.jar"])
  assert.deepEqual(titulos("org.ejemplo"), ["Ajedrez"])
})

test("sin extensión: un programa que empieza así va delante; un documento compite por parecido", () => {
  ficheros = [fichero("/falso/casa/firefox-nightly.AppImage", true), fichero("/falso/casa/firefox.txt"),
    fichero("/falso/casa/mi-fire.sh", true)]
  // `firefox.txt` se llama igual que la app: empatan y en Inicio gana la app.
  assert.deepEqual(titulos("firefox"), ["firefox-nightly.AppImage", "Firefox", "firefox.txt"])
  // Una subsecuencia suelta no basta para sacar un fichero: la lista se llenaría de ruido.
  ficheros = [fichero("/falso/casa/f-i-r-e.sh", true)]
  assert.deepEqual(titulos("fire"), ["Firefox"])
})

test("atajos: en su sección filtran en sitio; fuera, la fila navega allí", () => {
  ficheros = []
  assert.equal(resolveSearch("portapapeles", "keybinds" as any).inline, true)
  const [r] = resolveSearch("portapapeles", "inicio").results
  assert.equal(r.navigateTo, "keybinds")
  assert.equal(r.meta?.kbBinding, "Super+V")
})

const carpeta = (entradas: [string, boolean][], truncado = false) => ({
  estado: "ok", truncado,
  entradas: entradas.map(([nombre, esCarpeta]) => ({ nombre, carpeta: esCarpeta, ejecutable: false, mtime: 0 })),
})

test("una ruta solo la responde el explorador, y entra en la carpeta si se llama exactamente así", () => {
  ficheros = [fichero("/falso/casa/fire.pdf")]
  listados = {
    "/falso/casa": carpeta([["fire", true], ["fire.pdf", false]]),
    "/falso/casa/fire": carpeta([["dentro.txt", false]]),
  }
  assert.deepEqual(titulos("~/fir"), ["fire", "fire.pdf"])
  assert.deepEqual(titulos("~/fire"), ["fire", "dentro.txt"])
})

test("rutas sin contenido: texto de aviso, nunca una fila que abra algo inexistente", () => {
  listados = { "/r": { estado: "sin-permiso" }, "/c": { estado: "cargando" }, "/v": carpeta([]) }
  for (const [q, n] of [["/r/", 2], ["/c/", 1], ["/nada/", 1], ["/v/", 2]] as const) {
    const res = resolveSearch(q, "inicio").results
    assert.equal(res.length, n, q)
    assert.equal(res.at(-1)!.soloTexto, true, q)
  }
})

test("una carpeta enorme se recorta al tope y avisa de cuántas faltan", () => {
  listados = { "/g": carpeta(Array.from({ length: 60 }, (_, i) => [`f${i}`, false] as [string, boolean])) }
  const res = titulos("/g/")
  assert.equal(res.length, 24)
  assert.equal(res.at(-1), "38 más: escribe para filtrar")
})
