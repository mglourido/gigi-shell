// Planes para reordenar escritorios desde la barra: ninguna ventana se puede perder ni acabar en
// el escritorio temporal.
import { test } from "node:test"
import assert from "node:assert/strict"
import {
  crearPlanCambioIdsDesplazamiento, crearPlanCambioIdsIntercambio, crearPlanDesplazamiento,
  crearPlanIntercambio, invertirCambios, type CambioId,
} from "../../../../ags/servicios/escritorios/plan.ts"

const clientes = [1, 2, 2, 3, 5].map((id, i) => ({ address: `0x${i}`, workspace: { id } }))
const rotos = [{ workspace: { id: 1 } }, { address: 7, workspace: { id: 1 } }, { address: "0xf", workspace: null }]

/** Dónde queda cada ventana tras aplicar los movimientos. */
function mover(movimientos: { direccion: string; idDestino: number }[]) {
  const donde = Object.fromEntries(clientes.map((c) => [c.address, c.workspace.id]))
  for (const m of movimientos) donde[m.direccion] = m.idDestino
  return Object.values(donde)
}

/** Lo mismo renumerando: cada cambio se lleva el escritorio entero y el destino debe estar libre. */
function renumerar(cambios: CambioId[]) {
  let ids = clientes.map((c) => c.workspace.id)
  const existentes = new Set([1, 2, 3, 5])
  for (const { desde, hasta } of cambios) {
    assert.ok(existentes.has(desde) && !existentes.has(hasta), `change_id ${desde}→${hasta} imposible`)
    existentes.delete(desde); existentes.add(hasta)
    ids = ids.map((id) => (id === desde ? hasta : id))
  }
  return ids
}

test("intercambiar: cada ventana acaba en el otro escritorio y el foco las sigue", () => {
  const plan = crearPlanIntercambio([...clientes, ...rotos], 1, 2, 2)
  assert.deepEqual(mover(plan.movimientos), [2, 1, 1, 3, 5])
  assert.equal(plan.idFocoDestino, 1)
  assert.equal(crearPlanIntercambio(clientes, 1, 2, 3).idFocoDestino, null)
  assert.deepEqual(crearPlanIntercambio(clientes, 2, 2, 2), { movimientos: [], idFocoDestino: null })
})

test("desplazar en cascada en los dos sentidos, mover ventanas o renumerar da lo mismo", () => {
  const ids = [1, 2, 3, 5]
  const escritorios = ids.map((id) => ({ id, monitorID: 0 }))
  for (const [origen, destino, esperado, foco] of [
    [1, 5, [5, 1, 1, 2, 3], 1],
    [5, 1, [2, 3, 3, 5, 1], 3],
  ] as const) {
    const plan = crearPlanDesplazamiento(clientes, origen, destino, ids, 2)
    assert.deepEqual(mover(plan.movimientos), esperado)
    assert.equal(plan.idFocoDestino, foco)
    assert.deepEqual(renumerar(crearPlanCambioIdsDesplazamiento(escritorios, origen, destino, ids)!.cambios), esperado)
  }
  assert.deepEqual(crearPlanDesplazamiento(clientes, 1, 4, ids, 1).movimientos, [])
  assert.deepEqual(crearPlanCambioIdsDesplazamiento(escritorios, 1, 1, ids), { cambios: [] })
})

test("renumerar solo cuando es seguro; si no, null y se mueven las ventanas", () => {
  const e = [{ id: 1, monitorID: 0 }, { id: 2, monitorID: 0 }, { id: 3, monitorID: 1 }, { id: -98, monitorID: 0 }]
  assert.deepEqual(renumerar(crearPlanCambioIdsIntercambio(e, 1, 2)!.cambios), [2, 1, 1, 3, 5])
  assert.equal(crearPlanCambioIdsIntercambio(e, 1, 7), null, "destino inexistente")
  assert.equal(crearPlanCambioIdsIntercambio(e, 1, 3), null, "monitores distintos")
  assert.equal(crearPlanCambioIdsIntercambio(e, 1, -98), null, "especial")
  assert.equal(crearPlanCambioIdsIntercambio([...e, { id: 9999 }], 1, 2), null, "temporal ocupado")
  // Si `hyprctl workspaces -j` dejara de dar ids numéricos, no se renumera a ciegas.
  assert.equal(crearPlanCambioIdsIntercambio([{ id: "1" }, { id: "2" }], 1, 2), null)
  assert.equal(crearPlanCambioIdsDesplazamiento(e, 1, 3, [1, 2, 3]), null)
})

test("deshacer invierte los cambios del último al primero", () => {
  assert.deepEqual(invertirCambios([{ desde: 1, hasta: 9999 }, { desde: 2, hasta: 1 }]),
    [{ desde: 1, hasta: 2 }, { desde: 9999, hasta: 1 }])
})
