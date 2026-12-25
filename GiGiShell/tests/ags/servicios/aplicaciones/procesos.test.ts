// Campos de /proc/<pid>/stat. El nombre del proceso va entre paréntesis y puede llevar espacios
// y paréntesis: contar campos desde el principio daría valores de otra columna.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { extraerInicioProceso, extraerPadreProceso } from "../../../../ags/servicios/aplicaciones/procesos.ts"

const stat = `42 (a) b) S 7 ${Array(17).fill("1").join(" ")} 98765 0`

test("lee ppid e inicio tras el último paréntesis", () => {
  assert.equal(extraerPadreProceso(stat), 7)
  assert.equal(extraerInicioProceso(stat), "98765")
})

test("contenido roto o proceso sin padre devuelven null", () => {
  for (const roto of ["", null, undefined, "sin parentesis", "1 (x) S"]) {
    assert.equal(extraerInicioProceso(roto), null)
    assert.equal(extraerPadreProceso(roto), null)
  }
  assert.equal(extraerPadreProceso("1 (init) S 0 1"), null)
})

test("el /proc de este kernel se interpreta", () => {
  const real = readFileSync("/proc/self/stat", "utf8")
  assert.equal(extraerPadreProceso(real), process.ppid)
  assert.match(extraerInicioProceso(real) ?? "", /^\d+$/)
})
