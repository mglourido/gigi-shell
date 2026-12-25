import test from "node:test"
import assert from "node:assert/strict"
import { crearCacheIconos } from "../../../../../ags/modulos/notificaciones/iconos/cache.ts"

test("la caché de iconos está acotada y expulsa el usado hace más tiempo, también con nulos", () => {
  const cache = crearCacheIconos<string | null>(2)
  const resueltos: string[] = []
  const pedir = (k: string) => cache.obtener(k, () => (resueltos.push(k), k === "b" ? null : k))
  pedir("a"); pedir("b"); pedir("b"); pedir("a"); pedir("c"); pedir("a"); pedir("b")
  assert.deepEqual(resueltos, ["a", "b", "c", "b"])
  cache.invalidar(); pedir("a")
  assert.equal(resueltos.at(-1), "a")
})
