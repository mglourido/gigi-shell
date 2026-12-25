import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, ejecutados, execAsync, simular, sistema, turno } from "../servicios/energia/_falsos.ts"

simular({ "gi://GLib": { default: GLib }, "ags/process": { execAsync } })
const { lanzarAnclado } = await import("../../../ags/utilidades/lanzarAnclado.ts")

test("si el lanzador anclado falla, la app se abre igual; un Exec vacío no hace nada", async () => {
  const n = ejecutados.length
  lanzarAnclado("   ")
  assert.equal(ejecutados.length, n)
  sistema.responder = (argv) => { if (argv[0] !== "sh") throw new Error("sin lanzador"); return "" }
  lanzarAnclado(" app --x ")
  await turno()
  assert.deepEqual(ejecutados.slice(n), [["/falso/config/hypr/scripts/lanzar-anclado.py", "app --x"], ["sh", "-c", "app --x"]])
})
