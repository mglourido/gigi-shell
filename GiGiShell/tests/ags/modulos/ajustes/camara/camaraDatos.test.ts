import { test } from "node:test"
import assert from "node:assert/strict"
import { ajustarAlPaso, camarasConocidas, haySeccionCamara, resumenFormatos } from "../../../../../ags/modulos/ajustes/camara/camaraDatos.ts"

const presente = { clave: "usb:1:2", nombre: "Zeta", nodo: "/dev/video0", usb: true }
const estado = {
  version: 1, preferida: "usb:1:2",
  dispositivos: {
    "usb:1:2": { nombre: "Zeta", controles: { brightness: 1 } },
    "serial:vieja": { controles: {} },
  },
} as never

test("presentes primero y sin duplicar; las recordadas sin nombre enseñan su clave", () => {
  const l = camarasConocidas([presente] as never, estado)
  assert.deepEqual(l.map((c) => [c.nombre, c.presente, c.nodo, c.guardados, c.preferida]), [
    ["Zeta", true, "/dev/video0", 1, true], ["serial:vieja", false, null, 0, false],
  ])
  assert.equal(haySeccionCamara([], estado), true)
  assert.equal(haySeccionCamara([], { version: 1, preferida: null, dispositivos: {} }), false)
})

test("el resumen de formatos corta a tres y omite los que no dan resolución", () => {
  const f = (codigo: string, ...resoluciones: string[]) => ({ codigo, descripcion: "", resoluciones })
  assert.equal(resumenFormatos([f("A", "2x2", "1x1"), f("B"), f("C", "3x3")]), "A hasta 2x2 · C hasta 3x3")
  assert.equal(resumenFormatos(["A", "B", "C", "D"].map((c) => f(c, "1x1"))).endsWith("C hasta 1x1 · …"), true)
  assert.equal(resumenFormatos([]), "")
})

test("el valor cae en la rejilla del control y no se sale del rango", () => {
  const c = { min: -10, max: 10, paso: 4 }
  assert.deepEqual([-99, -7, 1, 99].map((v) => ajustarAlPaso(v, c)), [-10, -6, 2, 10])
  assert.equal(ajustarAlPaso(3.4, { min: 0, max: 5, paso: 0 }), 3)
})

test("un camara.json con entradas rotas no rompe la lista: cada una sale con su clave", () => {
  // Retocado a mano o a medias: sin esto la sección Cámara entera «no se pudo construir».
  const roto = { version: 1, preferida: null, dispositivos: { a: null, b: { nombre: 7 }, c: "x", d: { nombre: "Buena" } } }
  const lista = camarasConocidas([], roto as never)
  assert.deepEqual(lista.map((c) => [c.clave, c.nombre, c.guardados]),
    [["a", "a", 0], ["b", "b", 0], ["d", "Buena", 0], ["c", "c", 0]].sort((x, y) => String(x[1]).localeCompare(String(y[1]), "es")))
})
