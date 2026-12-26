// Candidatos con los que se busca configuración, glifo e icono a partir de una clase de ventana.
// Un identificador en mayúsculas en `app_icons.json` o un tamaño fuera de rango se ignoran sin error.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { candidatosIdentificadorAplicacion, nombreBaseAplicacion, normalizarIdentificadorAplicacion, sinExtensionAplicacion } from "../../../../ags/servicios/aplicaciones/identificadores.ts"
import { obtenerGlifoAplicacion } from "../../../../ags/servicios/aplicaciones/glifos.ts"

const config = (n: string) => JSON.parse(readFileSync(new URL(`../../../../ags/config/${n}`, import.meta.url), "utf8"))

test("orden de candidatos: exacto, sin extensión y último segmento", () => {
  assert.deepEqual(candidatosIdentificadorAplicacion(" Org.Algo.Editor.desktop "),
    ["org.algo.editor.desktop", "org.algo.editor", "editor"])
  assert.equal(candidatosIdentificadorAplicacion("org.mozilla.firefox-esr")[0], "firefox")
  assert.equal(nombreBaseAplicacion("Juego.EXE"), "juego")
  for (const vacio of ["", "   ", null, undefined]) assert.deepEqual(candidatosIdentificadorAplicacion(vacio), [])
})

test("todas las claves de app_icons y tamanos_iconos se pueden llegar a encontrar", () => {
  for (const fichero of ["app_icons.json", "tamanos_iconos.json"]) {
    for (const clave of Object.keys(config(fichero))) assert.equal(clave, clave.trim().toLowerCase(), `${fichero}: ${clave}`)
  }
  for (const [app, tamano] of Object.entries(config("tamanos_iconos.json"))) {
    assert.ok(Number(tamano) >= 8 && Number(tamano) <= 24, `${app}: fuera de 8..24 se ignora`)
  }
  const [clave, glifo] = Object.entries(config("app_icons.json"))[0] as [string, string]
  assert.equal(obtenerGlifoAplicacion(null, clave.toUpperCase()), glifo)
  assert.equal(obtenerGlifoAplicacion("app-que-no-existe"), null)
})

test("los identificadores se comparan en minúsculas, sin espacios ni extensión", () => {
  assert.equal(normalizarIdentificadorAplicacion("  Org.Ejemplo.App "), "org.ejemplo.app")
  assert.equal(sinExtensionAplicacion("Org.Ejemplo.App.desktop"), "org.ejemplo.app")
  assert.equal(sinExtensionAplicacion("Juego.EXE"), "juego")
  assert.deepEqual([normalizarIdentificadorAplicacion(null), sinExtensionAplicacion(undefined)], ["", ""])
})
