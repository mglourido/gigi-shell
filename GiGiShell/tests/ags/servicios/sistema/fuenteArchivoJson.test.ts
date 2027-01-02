import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { basename, dirname } from "node:path"
import { simular } from "../energia/_falsos.ts"

const ruta = "/falso/config/gigishell/updates.json"
const ficheros = new Map<string, { ok: boolean; texto: string }>()
const directorios = new Set<string>()
const monitores: Array<{ ruta: string; flags: unknown; cancelable: unknown; changed?: (...args: any[]) => void }> = []
let fallaMonitor = false

const GLib = {
  FileTest: { IS_DIR: 1 },
  file_test: (r: string) => directorios.has(r),
  mkdir_with_parents: (r: string) => { directorios.add(r); return 0 },
  path_get_dirname: dirname,
  path_get_basename: basename,
  file_get_contents: (r: string): [boolean, Uint8Array] => {
    const archivo = ficheros.get(r)
    if (!archivo) throw new Error(`no existe ${r}`)
    return [archivo.ok, new TextEncoder().encode(archivo.texto)]
  },
}

const Gio = {
  FileMonitorFlags: { NONE: 0 },
  file_new_for_path: (r: string) => ({
    monitor_directory: (flags: unknown, cancelable: unknown) => {
      const monitor: (typeof monitores)[number] = { ruta: r, flags, cancelable }
      monitores.push(monitor)
      if (fallaMonitor) throw new Error("sin monitor")
      return { connect: (_senal: string, changed: (...args: any[]) => void) => { monitor.changed = changed; return 1 } }
    },
  }),
}

const createState = (inicial: unknown) => {
  let valor = inicial
  const leer = (() => valor) as (() => unknown) & { get: () => unknown }
  leer.get = () => valor
  return [leer, (nuevo: unknown) => { valor = nuevo }] as const
}

simular({
  "gi://GLib": { default: GLib },
  "gi://Gio": { default: Gio },
  ags: { createState },
})

const { crearFuenteArchivoJson } = await import("../../../../ags/servicios/sistema/fuenteArchivoJson.ts")
const crear = () => crearFuenteArchivoJson({
  ruta,
  vacio: { valor: 0 },
  interpretar: JSON.parse,
  etiqueta: "fuente",
})
const archivo = (r: string) => ({ get_basename: () => basename(r) })
const cambio = (monitor: (typeof monitores)[number], r: string, otro: string | null = null) => {
  monitor.changed?.(monitor, archivo(r), otro ? archivo(otro) : null)
}

beforeEach(() => {
  ficheros.clear()
  directorios.clear()
  monitores.length = 0
  fallaMonitor = false
})

test("lee el JSON inicial y observa el directorio para sobrevivir al rename atómico", () => {
  ficheros.set(ruta, { ok: true, texto: '{"valor":1}' })
  const estado = crear()

  assert.deepEqual(estado.get(), { valor: 1 })
  assert.ok(directorios.has(dirname(ruta)), "crea la carpeta si todavía no existe")
  assert.deepEqual(monitores.map(({ ruta: carpeta, flags, cancelable }) => [carpeta, flags, cancelable]), [
    [dirname(ruta), Gio.FileMonitorFlags.NONE, null],
  ])

  const monitor = monitores[0]
  ficheros.set(ruta, { ok: true, texto: '{"valor":2}' })
  cambio(monitor, `${dirname(ruta)}/.updates.tmp`, ruta)
  assert.deepEqual(estado.get(), { valor: 2 })
})

test("si el archivo aún no existe al iniciar, escucha su creación", () => {
  const estado = crear()
  assert.deepEqual(estado.get(), { valor: 0 })
  assert.equal(monitores.length, 1)

  ficheros.set(ruta, { ok: true, texto: '{"valor":4}' })
  cambio(monitores[0], ruta)
  assert.deepEqual(estado.get(), { valor: 4 })
})

test("ignora otros archivos y degrada a vacío si el archivo falta, falla o trae JSON roto", () => {
  ficheros.set(ruta, { ok: true, texto: '{"valor":1}' })
  const estado = crear()
  const monitor = monitores[0]

  cambio(monitor, `${dirname(ruta)}/otra-preferencia.json`)
  assert.deepEqual(estado.get(), { valor: 1 })

  ficheros.delete(ruta)
  cambio(monitor, ruta)
  assert.deepEqual(estado.get(), { valor: 0 })

  ficheros.set(ruta, { ok: false, texto: '{"valor":2}' })
  cambio(monitor, ruta)
  assert.deepEqual(estado.get(), { valor: 0 })

  ficheros.set(ruta, { ok: true, texto: "{" })
  cambio(monitor, ruta)
  assert.deepEqual(estado.get(), { valor: 0 })
})

test("un fallo al crear el monitor no impide leer el estado inicial", () => {
  ficheros.set(ruta, { ok: true, texto: '{"valor":3}' })
  fallaMonitor = true
  const errores: unknown[][] = []
  const errorOriginal = console.error
  console.error = (...args: unknown[]) => errores.push(args)
  try {
    const estado = crear()
    assert.deepEqual(estado.get(), { valor: 3 })
    assert.equal(errores.length, 1)
    assert.equal(errores[0][0], "[fuente] monitor:")
  } finally {
    console.error = errorOriginal
  }
})
