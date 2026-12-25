// El rótulo de un icono de ventana a partir del título que publica cada app.
import { test } from "node:test"
import assert from "node:assert/strict"
import { construirDescripcionEscritorio as d } from "../../../../../ags/modulos/barra/escritorios/descripcion.ts"

test("quita el nombre de la app de los extremos del título", () => {
  assert.equal(d({ nombreAplicacion: "Firefox", titulo: "Una página — Firefox" }), "Firefox\nUna página")
  assert.equal(d({ claseAplicacion: "org.gnome.text_editor", titulo: "notas.txt - Text Editor" }), "Text Editor\nnotas.txt")
  assert.equal(d({ nombreAplicacion: "C++ (dev)", titulo: "C++ (dev): a.cpp" }), "C++ (dev)\na.cpp")
  assert.equal(d({ nombreAplicacion: "Spotify", titulo: "spotify" }), "Spotify")
})

test("en un terminal deja solo la carpeta actual", () => {
  const kitty = (titulo: string) => d({ nombreAplicacion: "kitty", claseAplicacion: "kitty", titulo })
  assert.equal(kitty("ana@pc:~/proyectos/web/"), "kitty\nweb")
  assert.equal(kitty("ana@pc: ~"), "kitty\n~")
  assert.equal(kitty("vim notas"), "kitty\nvim notas")
})

test("datos vacíos, caracteres de control y títulos largos", () => {
  assert.equal(d({}), "Aplicación")
  assert.equal(d({ claseInicial: "juego.exe", titulo: null }), "Juego")
  assert.equal(d({ nombreAplicacion: "A", titulo: "uno\n\tdos" }), "A\nuno dos")
  const largo = d({ nombreAplicacion: "A", titulo: "😀".repeat(60) }).split("\n")[1]
  assert.equal(Array.from(largo).length, 44)
  assert.ok(largo.endsWith("😀…"), "no parte un carácter por la mitad")
})
