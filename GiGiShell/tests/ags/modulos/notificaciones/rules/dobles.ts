// Dobles para cargar en Node los módulos de reglas que tocan el sistema (`ags`, `gi://GLib`, la
// lectura y escritura de JSON). Nada se lee ni se escribe en disco: el "disco" es un objeto en
// memoria, indexado por nombre de fichero. Hay que llamar a `instalarDobles()` ANTES de importar
// (con `await import`) el módulo que se prueba.
import { registerHooks } from "node:module"

export interface Entorno {
  /** Ficheros de `~/.config/gigishell/` simulados: nombre → contenido ya interpretado. */
  disco: Record<string, unknown>
  /** Cuántas veces se ha guardado cada fichero. */
  guardados: Record<string, number>
  /** Órdenes lanzadas con `execAsync`. */
  ordenes: string[][]
}

/** Como contenido de un fichero del disco: está, pero no es JSON. */
export const ILEGIBLE = "{a medias"

const DOBLE_AGS = `
export function createState(valor) {
  const suscritos = new Set()
  const leer = () => valor
  leer.get = leer
  leer.subscribe = (cb) => { suscritos.add(cb); return () => suscritos.delete(cb) }
  return [leer, (nuevo) => {
    if (Object.is(valor, nuevo)) return
    valor = nuevo
    for (const cb of suscritos) cb()
  }]
}`

const DOBLE_GLIB = `
const nombre = (ruta) => ruta.split("/").pop()
export default {
  FileTest: { EXISTS: 1 },
  get_user_config_dir: () => "/config-inventada",
  file_test: (ruta) => nombre(ruta) in globalThis.__entorno.disco,
  file_set_contents: (ruta, texto) => { globalThis.__entorno.disco[nombre(ruta)] = JSON.parse(texto) },
}`

const DOBLE_JSON = `
const nombre = (ruta) => ruta.split("/").pop()
const copia = (v) => JSON.parse(JSON.stringify(v))
export function cargarJson(ruta, porDefecto) {
  return cargarJsonCrudo(ruta) ?? porDefecto
}
export function cargarJsonCrudo(ruta) {
  const e = globalThis.__entorno
  const n = nombre(ruta)
  return n in e.disco && e.disco[n] !== "{a medias" ? copia(e.disco[n]) : null
}
export function saveJsonAsync() {}
export function crearGuardadoJsonProgramado(ruta, etiqueta, demora, obtener) {
  return () => {
    const e = globalThis.__entorno
    e.disco[nombre(ruta)] = copia(obtener())
    e.guardados[nombre(ruta)] = (e.guardados[nombre(ruta)] ?? 0) + 1
  }
}`

/** `extra` sustituye más imports: especificador exacto → código ESM, o `{ json }`. */
export function instalarDobles(
  disco: Record<string, unknown> = {},
  extra: Record<string, string | { json: unknown }> = {},
): Entorno {
  const entorno: Entorno = { disco, guardados: {}, ordenes: [] }
  ;(globalThis as any).__entorno = entorno
  const dobles: Record<string, string | { json: unknown }> = {
    "ags": DOBLE_AGS,
    "gi://GLib": DOBLE_GLIB,
    "ags/process": "export const execAsync = async (orden) => { globalThis.__entorno.ordenes.push(orden) }",
    "../../../servicios/almacenamiento/json.ts": DOBLE_JSON,
    ...extra,
  }
  registerHooks({
    resolve(especificador, contexto, siguiente) {
      if (especificador in dobles) return { url: `doble:${especificador}`, shortCircuit: true }
      return siguiente(especificador, contexto)
    },
    load(url, contexto, siguiente) {
      if (!url.startsWith("doble:")) return siguiente(url, contexto)
      const doble = dobles[url.slice("doble:".length)]
      return typeof doble === "string"
        ? { format: "module", source: doble, shortCircuit: true }
        : { format: "json", source: JSON.stringify(doble.json), shortCircuit: true }
    },
  })
  return entorno
}
