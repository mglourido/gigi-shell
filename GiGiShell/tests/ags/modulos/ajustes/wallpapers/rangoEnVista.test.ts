// Qué filas de la lista de fondos llevan imagen: las visibles y una página por cada lado.
import assert from "node:assert/strict"
import test from "node:test"
import { rangoEnVista } from "../../../../../ags/modulos/ajustes/wallpapers/rangoEnVista.ts"

test("lo visible más una página por cada lado, sin salirse de la lista", () => {
  assert.deepEqual(rangoEnVista(0, 300, 6000, 100), [0, 10])
  assert.deepEqual(rangoEnVista(3000, 300, 6000, 100), [45, 60])
  assert.deepEqual(rangoEnVista(5700, 300, 6000, 100), [90, 100])
})

test("si cabe entera se carga toda, y sin tamaño o sin filas, nada", () => {
  assert.deepEqual(rangoEnVista(0, 337, 337, 3), [0, 3])
  assert.deepEqual(rangoEnVista(0, 0, 0, 90), [0, 0])
  assert.deepEqual(rangoEnVista(0, 337, 337, 0), [0, 0])
})
