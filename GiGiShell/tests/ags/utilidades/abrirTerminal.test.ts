import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, ejecutados, execAsync, simular } from "../servicios/energia/_falsos.ts"

let lanzador: object | null = { argExec: "-e", argHold: "--hold", argv: ["term", "--x"] }
simular({
  "gi://GLib": { default: GLib },
  "ags/process": { execAsync },
  "./rutas": { RAIZ_REPO: "/falso/repo" },
  "../servicios/aplicaciones/appsPredeterminadas": { lanzadorTerminal: () => lanzador },
})
const { abrirEnTerminal } = await import("../../../ags/utilidades/abrirTerminal.ts")

test("terminal: el comando viaja como un argumento; sin comando o sin terminal, rechaza", async () => {
  await abrirEnTerminal("echo a; echo b", "t")
  assert.deepEqual(ejecutados.at(-1), ["bash", "/falso/repo/ags/scripts/abrir-en-terminal.sh", "echo a; echo b", "-e", "--hold", "term", "--x"])
  await assert.rejects(abrirEnTerminal("", "t"))
  lanzador = null
  await assert.rejects(abrirEnTerminal("x", "t"))
})
