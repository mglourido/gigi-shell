// El vaciado de lo que guardó el respaldo: nada se borra del disco antes de estar a salvo.
import test from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, simular } from "../../../servicios/energia/_falsos.ts"

const DIR = "/falso/config/gigishell"
const disco = new Map<string, string>()
const ingeridas: string[] = []
let guardado: ((ok: boolean) => void) | null = null
let guardarRevienta = false
const [notifications] = createState<{ id: number }[]>([])

simular({
  "gi://GLib": { default: {
    ...GLib,
    file_test: (ruta: string) => disco.has(ruta),
    file_get_contents: (ruta: string) => [true, new TextEncoder().encode(disco.get(ruta)!)],
    unlink: (ruta: string) => { disco.delete(ruta) },
    rename: (de: string, a: string) => {
      disco.set(a, disco.get(de)!); disco.delete(de)
      return 0
    },
  } },
  "gi://Gio": { default: {
    FileQueryInfoFlags: { NONE: 0 },
    File: { new_for_path: () => ({ enumerate_children: () => {
      const nombres = [...disco.keys()].map((r) => r.slice(DIR.length + 1))
      return { next_file: () => { const n = nombres.shift(); return n === undefined ? null : { get_name: () => n } }, close: () => {} }
    } }) },
  } },
  "../store.ts": { notifications, guardarAlmacenYa: (fin: (ok: boolean) => void) => { if (guardarRevienta) throw new Error("disco"); guardado = fin } },
  "./ingesta.ts": { ingest: (n: any) => { if (n.summary === "explota") throw new Error("x"); ingeridas.push(n.summary) } },
})
console.log = () => {}; console.error = () => {}

const { drenarPendientes } = await import("../../../../../ags/modulos/notificaciones/procesamiento/drenado.ts")
const fichero = (...titulos: string[]) => JSON.stringify({ version: 1, notificaciones: titulos.map((titulo, hora) => ({ titulo, hora: hora + 1 })) })
const nombres = () => [...disco.keys()].map((r) => r.slice(DIR.length + 1))

test("no borra hasta que el almacén está en disco, y si falla se reintenta", () => {
  disco.set(`${DIR}/notif-pendientes.json`, fichero("uno", "explota", "dos"))
  drenarPendientes()
  assert.deepEqual(ingeridas.splice(0), ["uno", "dos"])
  assert.match(nombres()[0], /^notif-pendientes\.json\.procesando\.\d+$/)
  drenarPendientes() // con un guardado en curso no se ingiere dos veces
  assert.deepEqual(ingeridas, [])
  guardado!(false)
  assert.equal(disco.size, 1)
  drenarPendientes()
  assert.deepEqual(ingeridas.splice(0), ["uno", "dos"])
  guardado!(true)
  assert.equal(disco.size, 0)
})

test("un fichero ilegible se aparta una sola vez y no vuelve a leerse", () => {
  disco.set(`${DIR}/notif-pendientes.json`, "{a medias")
  for (let i = 0; i < 3; i++) { drenarPendientes(); guardado?.(true); guardado = null }
  assert.equal(disco.size, 1)
  assert.match(nombres()[0], /^notif-pendientes\.json\.procesando\.\d+\.corrupto$/)
  assert.equal(disco.values().next().value, "{a medias")
})

test("un vaciado que revienta no bloquea los siguientes", () => {
  disco.clear(); ingeridas.length = 0
  disco.set(`${DIR}/notif-pendientes.json`, fichero("tres"))
  guardarRevienta = true
  drenarPendientes()
  assert.equal(disco.size, 1, "sin guardar no se borra")
  guardarRevienta = false
  drenarPendientes()
  guardado!(true)
  assert.equal(disco.size, 0)
})
