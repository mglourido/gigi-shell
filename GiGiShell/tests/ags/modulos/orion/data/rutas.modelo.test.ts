import { test } from "node:test"
import assert from "node:assert/strict"
import {
  esConsultaRuta, interpretarRuta, filtrarEntradas, validarNombre, tramoSeleccionado,
  consultaTrasCambio, carpetaPadre, unirRuta,
} from "../../../../../ags/modulos/orion/data/rutas.modelo.ts"

const CASA = "/casa/u"
const ruta = (q: string) => {
  const r = interpretarRuta(q, CASA)!
  return [r.carpeta, r.prefijo]
}
const e = (nombre: string, carpeta = false) => ({ nombre, carpeta, ejecutable: false, mtime: 0 })

test("qué es una ruta y qué carpeta se lista con qué prefijo", () => {
  for (const no of ["firefox", "~usuario", "a/b", ""]) assert.equal(esConsultaRuta(no), false, no)
  assert.deepEqual(ruta("~"), [CASA, ""])
  assert.deepEqual(ruta("~/Docs/inf"), [`${CASA}/Docs`, "inf"])
  assert.deepEqual(ruta("/usr//lib/./x/../"), ["/usr/lib", ""])
  assert.deepEqual(ruta("/etc"), ["/", "etc"])
  assert.deepEqual(ruta("/a/.."), ["/", ""])
  assert.deepEqual(ruta("/../../"), ["/", ""])
  assert.equal(unirRuta("/", "etc"), "/etc")
  assert.equal(carpetaPadre("/etc"), "/")
})

test("filtrado: ocultos solo con punto, orden por parecido, carpetas antes y números naturales", () => {
  const todas = [e(".conf", true), e("img10"), e("img2"), e("Img", true), e("mi-img"), e("otro"), e("zzz", true)]
  const nombres = (p: string, max = 99) => filtrarEntradas(todas, p, max).visibles.map(x => x.nombre)
  assert.deepEqual(nombres(""), ["Img", "zzz", "img2", "img10", "mi-img", "otro"])
  assert.deepEqual(nombres("img"), ["Img", "img2", "img10", "mi-img"])
  assert.deepEqual(nombres(".c"), [".conf"])
  assert.equal(filtrarEntradas(todas, "", 2).restantes, 4)
  assert.equal(filtrarEntradas(todas, "", -1).visibles.length, 0)
})

test("renombrar: un nombre nunca puede convertirse en ruta", () => {
  for (const malo of ["", "  ", "a/b", "../x", ".", "..", "a\0b", "ñ".repeat(128)]) {
    assert.notEqual(validarNombre(malo), null, JSON.stringify(malo))
  }
  for (const bueno of ["a b", ".oculto", "it's $(x)", "ñ".repeat(127)]) assert.equal(validarNombre(bueno), null, bueno)
  assert.deepEqual(tramoSeleccionado("foto.tar.gz", false), [0, 8])
  assert.deepEqual(tramoSeleccionado(".bashrc", false), [0, 7])
  assert.deepEqual(tramoSeleccionado("v1.2", true), [0, 4])
})

test("tras renombrar o borrar, el buscador no vuelve a una ruta que ya no existe", () => {
  const tras = (q: string, nueva: string | null) => consultaTrasCambio(q, `${CASA}/d/viejo`, nueva, CASA)
  assert.equal(tras("~/d/viejo/", `${CASA}/d/nuevo`), "~/d/nuevo/")
  assert.equal(tras(`${CASA}/d/viejo/sub`, `${CASA}/d/nuevo`), `${CASA}/d/nuevo/sub`)
  assert.equal(tras("~/d/viejo/sub/", null), "~/d/")
  // Un hermano que empieza igual no es «dentro», y una búsqueda normal no se toca.
  assert.equal(tras("~/d/viejo2/", null), "~/d/viejo2/")
  assert.equal(tras("viejo", null), "viejo")
})
