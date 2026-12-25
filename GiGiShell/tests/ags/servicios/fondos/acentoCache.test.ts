import { test } from "node:test"
import assert from "node:assert/strict"
import {
  sello, leerEntradas, buscarEntrada, conEntrada, serializarEntradas, MAXIMO, VERSION_CACHE,
} from "../../../../ags/servicios/fondos/acentoCache.ts"

const paleta = ["#aa0000", "#00aa00", "#0000aa"]
const entrada = (ruta: string, extra: any = {}) => ({ ruta, sello: "s1", acentos: paleta, ...extra })
const fichero = (entradas: unknown[], version = VERSION_CACHE) => JSON.stringify({ version, entradas })

test("ida y vuelta, también de «este fondo no tiene acento»", () => {
  const lista = [entrada("/f/a.png"), entrada("/f/b.png", { acentos: null })]
  assert.deepEqual(leerEntradas(serializarEntradas(lista)), lista)
})

test("un fichero roto, de otro formato o de otra versión es una caché vacía", () => {
  for (const texto of ["", "{", "null", "7", '{"version":1}', fichero([entrada("/a")], VERSION_CACHE + 1)]) {
    assert.deepEqual(leerEntradas(texto), [], texto)
  }
})

test("lo que no sea una paleta de tres hex se descarta: acaba dentro de una hoja de estilo", () => {
  const malas = [
    null, {}, entrada(""), entrada("/a", { sello: "" }), entrada("/b", { acentos: ["#aa0000"] }),
    entrada("/c", { acentos: ["#aa0000", "#00aa00", "red; } * { opacity: 0"] }),
  ]
  const r = leerEntradas(fichero([...malas, entrada("/ok", { acentos: ["#AA0000", "#00AA00", "#0000AA"] })]))
  assert.deepEqual(r, [entrada("/ok")])
})

test("una entrada solo vale con su sello, se sustituye por ruta y se poda por la cola", () => {
  const lista = [entrada("/a"), entrada("/b")]
  assert.equal(buscarEntrada(lista, "/a", sello("s1"))?.ruta, "/a")
  assert.equal(buscarEntrada(lista, "/a", "s2"), null)
  assert.equal(buscarEntrada(lista, "/c", "s1"), null)
  assert.deepEqual(conEntrada(lista, entrada("/b", { sello: "s2" })).map((e) => [e.ruta, e.sello]), [["/b", "s2"], ["/a", "s1"]])
  let llena: any[] = []
  for (let i = 0; i <= MAXIMO; i++) llena = conEntrada(llena, entrada(`/${i}`))
  assert.equal(llena.length, MAXIMO)
  assert.equal(llena[0].ruta, `/${MAXIMO}`)
  assert.ok(!llena.some((e) => e.ruta === "/0"))
})
