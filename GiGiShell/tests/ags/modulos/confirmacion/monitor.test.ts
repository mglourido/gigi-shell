import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../../servicios/energia/_falsos.ts"

const monitores = ["A", "B"].map((n) => ({ get_connector: () => n }))
let enfocado: () => unknown = () => ({ name: "B" })
simular({
  "ags/gtk4/app": { default: { get_monitors: () => monitores } },
  "gi://AstalHyprland": { default: { get_default: () => ({ get_focused_monitor: () => enfocado() }) } },
})
const { monitorEnfocado } = await import("../../../../ags/modulos/confirmacion/monitor.ts")

test("el diálogo sale en el monitor con foco, o en el primero si no se sabe", () => {
  assert.equal(monitorEnfocado(), monitores[1])
  enfocado = () => ({ name: "Z" })
  assert.equal(monitorEnfocado(), monitores[0])
  enfocado = () => { throw new Error("sin Hyprland") }
  assert.equal(monitorEnfocado(), monitores[0])
})
