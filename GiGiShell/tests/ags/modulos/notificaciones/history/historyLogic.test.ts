import test from "node:test"
import assert from "node:assert/strict"
import {
  collapseDuplicates, trimByRecency, upsertEntry, type HistoryEntry,
} from "../../../../../ags/modulos/notificaciones/history/historyLogic.ts"

const entrada = (dedupKey: string, extra: Record<string, unknown> = {}) =>
  ({ dedupKey, app: "Editor", summary: dedupKey, body: "", appIcon: "", matchedRulesCount: 0, ...extra })

test("repetir sube al frente y cuenta; el tope expulsa la más antigua", () => {
  let lista: HistoryEntry[] = []
  for (const [i, k] of ["a", "b", "c"].entries()) lista = upsertEntry(lista, entrada(k, { appIcon: "i" }), i, 3)
  lista = upsertEntry(lista, entrada("a"), 10, 3)
  assert.deepEqual(lista.map((e) => [e.dedupKey, e.count]), [["a", 2], ["c", 1], ["b", 1]])
  assert.deepEqual([lista[0].firstSeen, lista[0].lastSeen, lista[0].appIcon], [0, 10, "i"])
  lista = upsertEntry(lista, entrada("d"), 11, 3)
  assert.deepEqual(lista.map((e) => e.dedupKey), ["d", "a", "c"])
})

test("lo que ya casa con una regla sale de «Detectadas» y no vuelve a entrar", () => {
  const lista = upsertEntry([], entrada("a"), 1, 3)
  assert.deepEqual(upsertEntry(lista, entrada("a", { matchedRulesCount: 1 }), 2, 3), [])
  // Sin cambios devuelve el mismo array: quien llama no guarda.
  assert.equal(upsertEntry(lista, entrada("z", { matchedRulesCount: 1 }), 2, 3), lista)
})

test("fundir duplicados suma y se queda con el texto más reciente", () => {
  const base = { app: "x", appIcon: "", summary: "s", sampleBody: "" }
  const [a] = collapseDuplicates([
    { ...base, dedupKey: "k", count: 2, firstSeen: 5, lastSeen: 8, sampleBody: "viejo" },
    { ...base, dedupKey: "k", count: 1, firstSeen: 1, lastSeen: 9, sampleBody: "nuevo" },
  ])
  assert.deepEqual([a.count, a.firstSeen, a.lastSeen, a.sampleBody], [3, 1, 9, "nuevo"])
})

test("repetir la que ya está arriba la cuenta, no la duplica", () => {
  let lista = upsertEntry([], entrada("a"), 1, 3)
  lista = upsertEntry(lista, entrada("a"), 2, 3)
  assert.deepEqual(lista.map((e) => [e.dedupKey, e.count]), [["a", 2]])
})

test("recortar un fichero desordenado se queda con las más recientes", () => {
  const lista = [3, 9, 1, 7].map((n) => ({ ...upsertEntry([], entrada(`k${n}`), n, 9)[0] }))
  assert.deepEqual(trimByRecency(lista, 2).map((e) => e.lastSeen), [9, 7])
  assert.equal(trimByRecency(lista, 4), lista)
})
