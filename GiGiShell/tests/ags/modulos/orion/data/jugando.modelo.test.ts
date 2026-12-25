import { test } from "node:test"
import assert from "node:assert/strict"
import { msVivo, duracionSesion, normalizarDireccion } from "../../../../../ags/modulos/orion/data/jugando.modelo.ts"

test("duración a partir de /proc; si algo no cuadra, nada en vez de un disparate", () => {
  assert.equal(msVivo("1000", 70), 60_000)
  assert.equal(msVivo(null, 70), null)
  assert.equal(msVivo("1000", null), null)
  assert.equal(msVivo("x", 70), null)
  assert.equal(msVivo("999999", 70), null)
  assert.equal(duracionSesion(59_999), "ahora")
  assert.equal(duracionSesion(12 * 60_000), "12 min")
  assert.equal(duracionSesion(65 * 60_000), "1 h 05 min")
  assert.equal(normalizarDireccion("0x55AB"), normalizarDireccion("55ab"))
  assert.equal(normalizarDireccion(undefined), "")
})
