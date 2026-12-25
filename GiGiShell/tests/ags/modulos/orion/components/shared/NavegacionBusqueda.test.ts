import { test } from "node:test"
import assert from "node:assert/strict"
import {
  NavegacionBusqueda, type ElementoNavegacionBusqueda,
} from "../../../../../../ags/modulos/orion/components/shared/NavegacionBusqueda.ts"

const activados: string[] = []
const marcados = new Set<string>()
const el = (id: string): ElementoNavegacionBusqueda => ({
  marcarSeleccionado: s => { s ? marcados.add(id) : marcados.delete(id) },
  activar: () => activados.push(id),
})
const lista = (p: string, n: number) => Array.from({ length: n }, (_, i) => el(`${p}${i}`))
const sel = () => [...marcados]

test("lista: da la vuelta, Intro activa lo marcado y sin elementos no hace nada", () => {
  const nav = new NavegacionBusqueda()
  assert.equal(nav.moverResultados(1), false)
  assert.equal(nav.activarSeleccionado(), false)
  nav.establecerResultados(lista("r", 3))
  assert.deepEqual(sel(), ["r0"])
  nav.moverResultados(-1)
  assert.deepEqual(sel(), ["r2"])
  nav.moverResultados(1)
  nav.activarSeleccionado()
  assert.deepEqual(activados.splice(0), ["r0"])
  nav.establecerResultados([])
  assert.deepEqual(sel(), [], "no queda nada marcado de la lista anterior")
})

test("cuadrícula: no se sale por los bordes ni por una última fila incompleta", () => {
  const nav = new NavegacionBusqueda()
  nav.establecerResultados(lista("g", 8), false, 6)
  assert.deepEqual(sel(), [])
  nav.moverEnCuadricula("derecha")
  assert.deepEqual(sel(), ["g0"])
  nav.moverEnCuadricula("izquierda")
  nav.moverEnCuadricula("arriba")
  assert.deepEqual(sel(), ["g0"])
  nav.moverEnCuadricula("abajo")
  assert.deepEqual(sel(), ["g6"])
  nav.moverEnCuadricula("derecha")
  nav.moverEnCuadricula("derecha")
  assert.deepEqual(sel(), ["g7"])
  nav.establecerResultados([])
})

test("submenú: se entra, se recorre, se sale; y si las acciones desaparecen vuelve a resultados", () => {
  const nav = new NavegacionBusqueda()
  nav.establecerResultados(lista("r", 2))
  assert.equal(nav.entrarSubmenu(), false, "sin acciones no hay submenú")
  nav.establecerAcciones(lista("a", 3))
  assert.equal(nav.entrarSubmenu(), true)
  assert.deepEqual(sel(), ["a0"])
  nav.moverVertical(-1)
  nav.activarSeleccionado()
  assert.deepEqual(activados.splice(0), ["a2"])
  assert.equal(nav.salirSubmenu(), true)
  assert.deepEqual(sel(), ["r0"])
  nav.entrarSubmenu()
  nav.establecerAcciones([])
  assert.equal(nav.estaEnSubmenu(), false)
  assert.deepEqual(sel(), ["r0"])
})
