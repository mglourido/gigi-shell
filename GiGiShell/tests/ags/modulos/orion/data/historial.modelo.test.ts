import { test } from "node:test"
import assert from "node:assert/strict"
import {
  registrar, olvidarApp, normalizarHistorial, tiempoRelativo, TOPE_HISTORIAL, type EntradaHistorial,
} from "../../../../../ags/modulos/orion/data/historial.modelo.ts"

const app = (id: string, ts: number): EntradaHistorial =>
  ({ tipo: "app", accion: "abierta", id, nombre: id, exec: id, icono: "", ts })

test("una app ocupa una sola fila y la lista tiene tope", () => {
  let lista: EntradaHistorial[] = []
  for (let i = 0; i < TOPE_HISTORIAL + 5; i++) lista = registrar(lista, app(`a${i}`, i))
  lista = registrar(lista, app("a10", 999))
  assert.equal(lista.length, TOPE_HISTORIAL)
  assert.equal(lista.filter(e => e.tipo === "app" && e.id === "a10").length, 1)
  assert.equal(lista[0].ts, 999)
  assert.equal(olvidarApp(lista, "no-esta"), lista, "sin cambio no debe reescribirse el fichero")
  assert.equal(olvidarApp(lista, "a10").length, TOPE_HISTORIAL - 1)
})

test("un fichero editado a mano o roto no tira el historial entero", () => {
  for (const basura of [null, 3, "x", {}, [app("suelto", 1)], { entradas: "no" }]) assert.deepEqual(normalizarHistorial(basura), [])
  const r = normalizarHistorial({ version: 1, entradas: [
    null, { tipo: "app" }, { tipo: "otro", id: "x" }, app("viejo", 1), app("viejo", 0),
    { tipo: "atajo", binding: "Super+K", ts: "ayer" }, { tipo: "app", id: "n", nombre: "N", accion: "?", ts: 5, exec: 7 },
  ] })
  assert.deepEqual(r.map(e => [e.tipo, e.ts]), [["app", 5], ["app", 1], ["atajo", 0]])
  assert.deepEqual(r[0], { tipo: "app", accion: "abierta", id: "n", nombre: "N", exec: "", icono: "", ts: 5 })
})

test("tiempo relativo, con un reloj que se ha atrasado incluido", () => {
  const min = 60_000, dia = 1440 * min
  const casos: [number, string][] = [
    [-5 * min, "ahora"], [59_000, "ahora"], [5 * min, "5 min"], [180 * min, "3 h"],
    [dia, "ayer"], [6 * dia, "6 d"], [21 * dia, "3 sem"],
  ]
  for (const [hace, texto] of casos) assert.equal(tiempoRelativo(1e12 - hace, 1e12), texto)
})
