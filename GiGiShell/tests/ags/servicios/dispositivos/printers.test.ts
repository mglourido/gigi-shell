import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, createState, ejecutados, execAsync, simular, sistema } from "../energia/_falsos.ts"

let salidas = { "list-unit-files": "", "is-enabled": "", "is-active": "" }
sistema.responder = (argv) => Object.entries(salidas).find(([v]) => argv.at(-1)!.includes(v))?.[1] ?? ""
simular({
  "gi://GLib": { default: GLib }, "ags": { createState }, "ags/process": { execAsync },
  "../../estado/shell": { withPrivilegedPrompt: (fn: () => unknown) => fn() },
})
const p = await import("../../../../ags/servicios/dispositivos/printers.ts")

test("sin CUPS no hay nada que activar", async () => {
  salidas = { "list-unit-files": "UNIT FILE STATE\n\n0 unit files listed.\n", "is-enabled": "not-found\n", "is-active": "inactive\ninactive\n" }
  await p.refresh()
  assert.deepEqual(p.printerStatus.get(), { available: false, enabled: false, active: false })
  await p.setCupsEnabled(true)
  assert.equal(ejecutados.some((a) => a[0] === "pkexec"), false)
})

test("«inactive» y «disabled» no cuentan; basta una de las dos unidades activa", async () => {
  salidas = { "list-unit-files": "cups.socket enabled\ncups.service disabled\n", "is-enabled": "disabled\ndisabled\n", "is-active": "inactive\ninactive\n" }
  await p.refresh()
  assert.deepEqual(p.printerStatus.get(), { available: true, enabled: false, active: false })
  salidas["is-enabled"] = "enabled\ndisabled\n"
  salidas["is-active"] = "active\ninactive\n"
  await p.refresh()
  assert.deepEqual(p.printerStatus.get(), { available: true, enabled: true, active: true })
})

test("el panel web de CUPS se abre en el equipo local, sin pedir privilegios", () => {
  p.openCupsWeb()
  assert.deepEqual(ejecutados.at(-1), ["xdg-open", "http://localhost:631"])
})
