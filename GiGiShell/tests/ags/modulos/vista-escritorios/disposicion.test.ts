// Tamaños de las miniaturas, salto de la rueda y tope de iconos del rótulo.
import { test } from "node:test"
import assert from "node:assert/strict"
import { maximoIconos, repartirFilas, tamanoMiniatura, tamanoVistaGrande, valorFilaSiguiente } from "../../../../ags/modulos/vista-escritorios/disposicion.ts"

test("tres por fila", () => {
  assert.deepEqual(repartirFilas([1, 2, 3, 4]), [[1, 2, 3], [4]])
  assert.deepEqual(repartirFilas([]), [])
})

test("caben 3x3 y la vista grande deja debajo la primera fila, en apaisado y vertical", () => {
  for (const [ancho, alto] of [[2048, 1152], [1080, 1920], [3440, 1440]]) {
    const p = ancho / alto
    const m = tamanoMiniatura(ancho, alto, p, 32, 32)
    assert.ok(3 * m.ancho + 4 * 32 <= ancho && 3 * m.alto + 4 * 32 <= alto, `${ancho}x${alto}`)
    const g = tamanoVistaGrande(p, m.ancho, m.alto, alto, 32, 32)
    assert.ok(g.alto + m.alto + 3 * 32 <= alto && g.ancho <= ancho && g.ancho > m.ancho)
  }
})

test("la rueda salta filas enteras sin salirse", () => {
  assert.equal(valorFilaSiguiente(0, 100, 1, 250), 100)
  assert.equal(valorFilaSiguiente(130, 100, 1, 250), 200)
  assert.equal(valorFilaSiguiente(200, 100, 1, 250), 250)
  assert.equal(valorFilaSiguiente(50, 100, -1, 250), 0)
  assert.equal(valorFilaSiguiente(40, 0, 1, 250), 40)
  assert.equal(valorFilaSiguiente(40, 100, 1, -5), 0)
})

test("iconos que caben en el rótulo", () => {
  assert.equal(maximoIconos(300), 12)
  for (const ancho of [0, 40, NaN]) assert.equal(maximoIconos(ancho), 0)
})
