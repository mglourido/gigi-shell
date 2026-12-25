import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, createState, ejecutados, execAsync, relojes, simular, sistema, turno } from "../energia/_falsos.ts"

sistema.responder = () => { throw new Error("sin ps") }
simular({
  "gi://GLib": { default: { ...GLib, SOURCE_CONTINUE: true } },
  "ags": { createState }, "ags/process": { execAsync },
  "ags/file": { readFileAsync: () => Promise.reject(new Error("sin /proc")) },
})
const r = await import("../../../../ags/servicios/sistema/recursos.ts")

test("un solo timer por fuente aunque haya varias barras, y muere con la última", () => {
  const a = r.adquirirMetricas()
  const b = r.adquirirMetricas()
  assert.equal(relojes.size, 1)
  a(); a() // soltar dos veces no resta dos
  assert.equal(relojes.size, 1)
  b()
  assert.equal(relojes.size, 0)
})

test("`ps` solo corre con un detalle abierto, y si falla se ve «—»", async () => {
  assert.equal(ejecutados.length, 0)
  const soltar = r.adquirirDetalleProcesos()
  await turno()
  assert.deepEqual(ejecutados, [["ps", "axch", "-o", "pcpu,rss,comm"]])
  assert.equal(r.procesoCpu.get(), "—")
  soltar()
  assert.equal(relojes.size, 0)
})
