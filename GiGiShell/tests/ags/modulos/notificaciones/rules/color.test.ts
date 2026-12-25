import test from "node:test"
import assert from "node:assert/strict"
import { COLOR_PRESETS, hexToRgb, isValidHex, normalizeHex } from "../../../../../ags/modulos/notificaciones/rules/color.ts"

test("lo tecleado queda como #rrggbb en minúsculas, o se descarta", () => {
  assert.equal(normalizeHex(" A6E3A1 "), "#a6e3a1")
  assert.equal(normalizeHex("#F0a"), "#ff00aa")
  for (const malo of ["", "#", "rojo", "#12", "#1234", "#gggggg", "red; } * {"]) {
    assert.equal(normalizeHex(malo), undefined, malo)
  }
})

test("los preajustes son válidos y se convierten a rgb", () => {
  for (const { hex, name } of COLOR_PRESETS) {
    assert.ok(isValidHex(hex) && name, hex)
  }
  assert.equal(hexToRgb("#89b4fa"), "137,180,250")
  assert.equal(hexToRgb("cualquiera"), "255,255,255")
})
