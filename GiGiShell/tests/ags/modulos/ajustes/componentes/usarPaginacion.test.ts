import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular } from "../../../servicios/energia/_falsos.ts"

/** Accesor perezoso: se recalcula al leer, como lo usa el módulo (`x()` y `x.get()`). */
const derivado = <T>(f: () => T) => Object.assign(() => f(), { get: f })
simular({ ags: { createState, createComputed: derivado } })
const usarPaginacion = (await import("../../../../../ags/modulos/ajustes/componentes/usarPaginacion.ts")).default

test("pagina y no se queda en una página que ya no existe", () => {
  const [lista, poner] = createState([1, 2, 3, 4, 5])
  const p = usarPaginacion(lista as any, 2)
  assert.deepEqual([p.paginas.get(), p.pagina.get(), p.visibles.get()], [3, 0, [1, 2]])
  p.irAPagina(99)
  assert.deepEqual([p.pagina.get(), p.visibles.get()], [2, [5]])
  poner([1, 2, 3])
  assert.deepEqual([p.paginas.get(), p.pagina.get(), p.visibles.get()], [2, 1, [3]])
  p.irAPagina(-4)
  assert.equal(p.pagina.get(), 0)
  poner([])
  assert.deepEqual([p.paginas.get(), p.visibles.get()], [1, []])
})
