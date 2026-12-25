// La hoja que quita la transparencia es la mitad de un par con los `lamina()` del SCSS: si las
// dos mitades se separan, el ajuste deja de hacer nada sin ningún error.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { hojaOpaca } from "../../../../ags/servicios/energia/opacidadCss.ts"

const AGS = fileURLToPath(new URL("../../../../ags", import.meta.url))
const scss = ["estilos", "modulos/orion"]
  .flatMap((d) => readdirSync(join(AGS, d), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".scss"))
    .map((f) => readFileSync(join(AGS, d, f), "utf8")))
  .join("\n")
  .replace(/^\s*\/\/.*$/gm, "")

const temas = [...new Set([...scss.matchAll(/@include (?:tema|orion)-fondo-shell\("([\w-]+)"/g)].map((m) => m[1]))]
const nombresScss = new Set(
  [...scss.matchAll(/lamina\("(--[\w#{}$-]+)"/g)]
    .flatMap(([, n]) => (n.includes("#{$clase}") ? temas.map((t) => n.replace("#{$clase}", t)) : [n])),
)
const definidas = new Map(
  [...hojaOpaca(true).matchAll(/(--lamina-[\w-]+): ([^;]+);/g)].map((m) => [m[1], m[2]]),
)

test("apagado es la hoja vacía (cada var() cae en su reserva translúcida)", () => {
  assert.equal(hojaOpaca(false), "")
})

test("define exactamente las láminas que usa el SCSS, ni de más ni de menos", () => {
  assert.ok(temas.length >= 2 && nombresScss.size > temas.length, "no se ha sabido leer el SCSS")
  assert.deepEqual([...definidas.keys()].sort(), [...nombresScss].sort())
})

test("cada color es el de su reserva, sin alfa", () => {
  const reservas = [...scss.matchAll(/lamina\("(--lamina-[\w-]+)", rgba\((\d+), (\d+), (\d+), [\d.]+\)\)/g)]
  assert.ok(reservas.length > 0)
  for (const [, nombre, r, g, b] of reservas) assert.equal(definidas.get(nombre), `rgb(${r}, ${g}, ${b})`, nombre)
})

test("también anula el desenfoque, con la variable que lee el SCSS", () => {
  assert.match(hojaOpaca(true), /--filtro-fondo-paneles: none;/)
  assert.match(scss, /var\(--filtro-fondo-paneles,/)
})
