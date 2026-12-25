// Qué escritorios enseña la barra y en qué orden van los iconos.
import { test } from "node:test"
import assert from "node:assert/strict"
import {
  actualizarMemoriaPosiciones, ordenarClientesEscritorio, recordarEscritorioReciente,
  seleccionarEscritoriosRecientes, type MemoriaPosiciones,
} from "../../../../../ags/modulos/barra/escritorios/orden.ts"

const v = (address: string, x: number | null, y: number | null, fullscreen = 0) => ({ address, x, y, fullscreen })
const orden = (clientes: ReturnType<typeof v>[], memoria?: MemoriaPosiciones) =>
  ordenarClientesEscritorio(clientes, memoria).map((c) => c.address)

test("filas de arriba abajo y de izquierda a derecha; sin posición, al final", () => {
  assert.deepEqual(orden([v("d", null, null), v("c", 0, 500), v("b", 900, 0), v("a", 0, 0), v("e", 0, 0)]),
    ["a", "e", "b", "c", "d"])
  assert.deepEqual(ordenarClientesEscritorio(null), [])
})

test("una ventana maximizada conserva el hueco que tenía, y lo cerrado se olvida", () => {
  const memoria: MemoriaPosiciones = new Map()
  actualizarMemoriaPosiciones(memoria, [v("a", 0, 0), v("b", 900, 0)])
  const maximizada = [v("a", 0, 0), v("b", 0, 0, 1)]
  actualizarMemoriaPosiciones(memoria, maximizada)
  assert.deepEqual(orden([v("b", -5, 0, 1), v("a", 0, 0)], memoria), ["a", "b"])
  assert.deepEqual(orden([v("b", -5, 0, 1), v("a", 0, 0)]), ["b", "a"])
  actualizarMemoriaPosiciones(memoria, [v("a", 0, 0)])
  assert.deepEqual([...memoria.keys()], ["a"])
})

test("el historial ignora especiales y el escritorio temporal", () => {
  assert.deepEqual(recordarEscritorioReciente([1, 2], 2), [2, 1])
  for (const id of [0, -98, 9999, NaN]) assert.deepEqual(recordarEscritorioReciente([1], id), [1])
})

test("con límite: el enfocado y los recientes, siempre ordenados por id", () => {
  const todos = [5, 1, 4, 2, 3].map((id) => ({ id }))
  const ids = (recientes: number[], enfocado: number, limite: number) =>
    seleccionarEscritoriosRecientes(todos, recientes, enfocado, limite).map((e) => e.id)
  assert.deepEqual(ids([4, 2], 5, 3), [2, 4, 5])
  assert.deepEqual(ids([99], 5, 3), [1, 2, 5])
  assert.deepEqual(ids([], 1, 9), [1, 2, 3, 4, 5])
  assert.deepEqual(ids([], 3, 0), [3])
  assert.deepEqual(ids([], 3, NaN), [3])
})
