import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { hojaDePaleta, paletaDeSalida, hexDeRgba } from "../../../../ags/servicios/fondos/acentoCss.ts"
import { ACENTOS_FABRICA } from "../../../../ags/servicios/fondos/acentoAjustes.ts"

const paleta = ["#aa0000", "#00aa00", "#0000aa"]
const colores = readFileSync(new URL("../../../../ags/estilos/_colores.scss", import.meta.url), "utf8")
const funciones = [...colores.matchAll(/@function acento[\w-]*\([^)]*\)\s*\{ @return acento-var(?:-sobre)?\("(--[\w-]+)", \$(\w+)/g)]
  .map(([, variable, reserva]) => ({ variable, reserva }))

test("salida del extractor: solo tres hex bien formados", () => {
  assert.deepEqual(paletaDeSalida(`${JSON.stringify({ acentos: paleta, brutos: paleta })}\n`), paleta)
  for (const mala of ["", "Traceback", "{}", "null", '{"acentos":["#aa0000"]}', '{"acentos":["#aaa","#00aa00","#0000aa"]}']) {
    assert.equal(paletaDeSalida(mala), null, mala)
  }
})

test("la hoja es todo o nada", () => {
  for (const mala of [null, [], ["#aa0000"], ["#aa0000", "#00aa00", "}"]]) assert.equal(hojaDePaleta(mala), "")
  assert.match(hojaDePaleta(paleta), /^:root \{ .*--acento: #aa0000;.*\}\n$/)
  assert.equal(hexDeRgba({ red: 1, green: 0, blue: 0.5 }), "#ff0080")
})

// Las dos mitades viven en lenguajes distintos y discrepar no da ningún error.
test("la hoja define todas las variables que usa el tema", () => {
  assert.ok(funciones.length >= 5, "no se han reconocido las funciones acento*() de _colores.scss")
  const definidas = new Set([...hojaDePaleta(paleta).matchAll(/(--[\w-]+):/g)].map((m) => m[1]))
  for (const { variable } of funciones) assert.ok(definidas.has(variable), variable)
})

test("los colores de fábrica coinciden con las reservas del tema", () => {
  const reserva = (variable: string) => {
    const nombre = funciones.find((f) => f.variable === variable)!.reserva
    return colores.match(new RegExp(`^\\$${nombre}:\\s*(#[0-9a-fA-F]{6})`, "m"))![1].toLowerCase()
  }
  assert.deepEqual(["--acento", "--acento-2", "--acento-3"].map(reserva), [...ACENTOS_FABRICA])
})
