import { test } from "node:test"
import assert from "node:assert/strict"
import { ejecutados, execAsync, simular, sistema } from "../servicios/energia/_falsos.ts"

simular({ "ags/process": { execAsync } })
const { blurSuave } = await import("../../../ags/utilidades/blurSuave.ts")

test("blur: las órdenes van en orden y un fallo no corta la cola", async () => {
  sistema.responder = () => { throw new Error("sin hyprland") }
  const desde = ejecutados.length
  await Promise.all([blurSuave("a", true), blurSuave("a", false)])
  assert.deepEqual(ejecutados.slice(desde).map((a) => a.at(-1)), [`GiGiShell.blur_suave("a", true)`, `GiGiShell.blur_suave("a", false)`])
})
