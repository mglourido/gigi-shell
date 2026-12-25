import { test } from "node:test"
import assert from "node:assert/strict"
import { resolve, MAX_RESULTADOS } from "../../../../../ags/modulos/orion/search/engine.ts"
import { fuzzy } from "../../../../../ags/modulos/orion/search/fuzzy.ts"
import type { SearchHandler, HandlerMatch, SearchResult } from "../../../../../ags/modulos/orion/search/types.ts"

const fila = (id: string): SearchResult => ({ id, title: id, action: () => {} })
const filas = (p: string, n: number) => Array.from({ length: n }, (_, i) => fila(`${p}${i}`))
const handler = (id: string, m: HandlerMatch, extra: Partial<SearchHandler> = {}): SearchHandler =>
  ({ id, defaultFor: [], inlineFor: [], match: () => m, ...extra })
const ids = (hs: SearchHandler[], q = "x") => resolve(hs, q, "inicio").results.map(r => r.id)

test("las fuentes se intercalan por turnos sin que ninguna quede fuera del tope", () => {
  const a = handler("a", { score: 0.7, build: () => filas("a", 100) })
  const b = handler("b", { score: 0.8, build: () => filas("b", 2) })
  const r = ids([a, b])
  assert.equal(r.length, MAX_RESULTADOS)
  assert.deepEqual(r.slice(0, 6), ["b0", "a0", "b1", "a1", "a2", "a3"])
})

test("`primero` va entero delante y `filas` se ordenan juntas por similitud", () => {
  const puntuada = (id: string, similitud: number) => ({ similitud, crear: () => fila(id) })
  const ficheros = handler("f", {
    score: 0.6, primero: true, build: () => filas("p", 2), filas: [puntuada("fich", 2000)],
  })
  const apps = handler("apps", { score: 0.75, filas: [puntuada("app", 1600), puntuada("app2", 100)] })
  assert.deepEqual(ids([ficheros, apps]), ["p0", "p1", "fich", "app", "app2"])
})

test("inline solo cuando manda el handler de la sección; sin señal no hay nada", () => {
  const atajos = handler("k", { score: 0.72, build: () => filas("k", 1) }, { defaultFor: ["keybinds"], inlineFor: ["keybinds"] })
  const apps = handler("apps", { score: 0.75, build: () => filas("a", 1) })
  assert.deepEqual(resolve([atajos, apps], "x", "keybinds"), { inline: true, results: [], handlerId: "k" })
  assert.equal(resolve([atajos, apps], "x", "inicio").inline, false)
  assert.equal(resolve([atajos, apps], "   ", "inicio").handlerId, null)
  assert.deepEqual(resolve([handler("n", { score: 0 })], "x", "inicio"), { inline: false, results: [], handlerId: null })
})

test("fuzzy: idéntico > empieza > contiene > subsecuencia, y null si falta una letra", () => {
  const s = (t: string) => fuzzy(t, "fire") ?? -1
  assert.ok(s("Fire") > s("Firefox") && s("Firefox") > s("Campfire") && s("Campfire") > s("Find relay"))
  assert.ok(s("Find relay") > 0)
  assert.equal(fuzzy("Terminal", "fire"), null)
})
