import { test } from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { alternarModoDaltonismo, MODOS_DALTONISMO, normalizarModoDaltonismo } from "../../../../../ags/modulos/ajustes/accesibilidad/daltonismo.ts"

const hypr = (ruta: string) => fileURLToPath(new URL(`../../../../../hypr/${ruta}`, import.meta.url))

test("cada modo que ofrece Ajustes lo reconoce el config y tiene su shader", () => {
  const lua = readFileSync(hypr("gigishell/daltonismo.lua"), "utf8")
  for (const modo of MODOS_DALTONISMO) {
    assert.ok(existsSync(hypr(`shaders/daltonismo-${modo}.frag`)), modo)
    assert.match(lua, new RegExp(`^\\s*${modo}\\s*=\\s*true`, "m"))
  }
})

test("un valor guardado desconocido apaga el filtro y pulsar el activo también", () => {
  for (const malo of [null, undefined, "Protanopia", 1, {}]) assert.equal(normalizarModoDaltonismo(malo), "ninguno")
  assert.equal(alternarModoDaltonismo("protanopia", "tritanopia"), "tritanopia")
  assert.equal(alternarModoDaltonismo("tritanopia", "tritanopia"), "ninguno")
})
