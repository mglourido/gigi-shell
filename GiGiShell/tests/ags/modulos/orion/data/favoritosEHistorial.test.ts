// Favoritos e historial de Orion: viven en ~/.local/share/orion y son del usuario.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, ficheros, GLib, simular } from "../../../servicios/energia/_falsos.ts"

const RUTA = "/falso/casa/.local/share/orion/favorites.json"
const HISTORIAL = "/falso/casa/.local/share/orion/historial.json"
const app = (id: string, exec = id) => ({ id, name: id.toUpperCase(), exec, iconName: `i-${id}` })
let validar: (l: any[]) => { list: any[]; anyChanged: boolean } = (list) => ({ list, anyChanged: false })
let resolver: (a: any) => any = (a) => ({ available: true, changed: false, exec: a.exec })
const invalidados: string[] = []
const escritos: [string, any][] = []
ficheros.set(RUTA, JSON.stringify([app("a"), app("viejo", "/opt/v1")]))
validar = (l) => ({ list: l.map((x) => (x.id === "viejo" ? { ...x, exec: "/opt/v2" } : x)), anyChanged: true })
simular({
  "gi://GLib": { default: GLib }, ags: { createState },
  "./appResolver": {
    validateFavorites: (l: any[]) => validar(l), resolveExec: (a: any) => resolver(a),
    invalidateCache: (e: string) => invalidados.push(e),
  },
  "../../../servicios/almacenamiento/json": {
    cargarJsonCrudo: () => ({ version: 1, entradas: [{ tipo: "app", accion: "abierta", id: "z", nombre: "Z", exec: "z", icono: "", ts: 1 }, { tipo: "raro" }] }),
    saveJsonAsync: (r: string, d: unknown) => escritos.push([r, d]),
  },
})
const h = await import("../../../../../ags/modulos/orion/data/historial.ts")
const f = await import("../../../../../ags/modulos/orion/data/favorites.ts")
const disco = () => JSON.parse(ficheros.get(RUTA)!)

test("al arrancar repara los comandos que cambiaron de sitio y lo guarda", () => {
  assert.equal(disco()[1].exec, "/opt/v2")
  assert.equal(f.favorites.get()[1].exec, "/opt/v2")
})

test("un fichero ausente, corrupto o que no es lista da lista vacía", () => {
  const copia = ficheros.get(RUTA)!
  for (const c of [undefined, "{", "{}", "[]"]) {
    if (c === undefined) ficheros.delete(RUTA); else ficheros.set(RUTA, c)
    assert.deepEqual(f.loadFromDisk(), [])
  }
  ficheros.set(RUTA, copia)
})

test("fijar y quitar persiste, sin duplicados, y queda en el historial", () => {
  f.addFavorite(app("b")); f.addFavorite(app("b"))
  assert.deepEqual(disco().map((x: any) => x.id), ["a", "viejo", "b"])
  assert.equal(f.isFavorite("b"), true)
  const [ruta, datos] = escritos.at(-1)!
  assert.equal(ruta, HISTORIAL)
  assert.deepEqual([datos.version, datos.entradas.map((e: any) => [e.id, e.accion, e.icono])],
    [1, [["b", "fijada", "i-b"], ["z", "abierta", ""]]])
  f.removeFavorite("b")
  assert.deepEqual([disco().map((x: any) => x.id), f.isFavorite("b")], [["a", "viejo"], false])
})

test("lanzar un favorito: olvida la caché, corrige la ruta o devuelve null", () => {
  resolver = () => ({ available: true, changed: true, exec: "/opt/v3" })
  assert.equal(f.healAndGetExec(f.favorites.get()[1]), "/opt/v3")
  assert.equal(disco()[1].exec, "/opt/v3")
  assert.equal(invalidados.at(-1), "/opt/v2")
  resolver = () => ({ available: false })
  assert.equal(f.healAndGetExec(f.favorites.get()[0]), null)
  assert.equal(disco().length, 2, "no se borra el favorito por no encontrarlo")
})

test("historial: apps y atajos; olvidar lo que no está no reescribe", () => {
  const antes = escritos.length
  h.registrarApp("abierta", { id: "  ", nombre: "x" }, "x")
  h.registrarApp("abierta", { id: "x", nombre: "" }, "x")
  h.registrarAtajo("", "nada")
  h.olvidarApp("no-existe")
  assert.equal(escritos.length, antes)
  h.registrarAtajo("SUPER+X", "Algo")
  h.registrarApp("abierta", { id: " z ", nombre: "Z" }, "z")
  assert.deepEqual(h.historial.get().map((e: any) => e.id ?? e.binding), ["z", "SUPER+X", "b"])
  h.olvidarApp("z")
  assert.equal(h.historial.get().some((e: any) => e.id === "z"), false)
  h.borrarHistorial()
  assert.deepEqual(escritos.at(-1)![1], { version: 1, entradas: [] })
})
