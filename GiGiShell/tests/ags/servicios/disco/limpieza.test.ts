import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, ejecutados, execAsync, simular, sistema } from "../energia/_falsos.ts"

let dialogos = 0
simular({
  "gi://GLib": { default: GLib }, "ags/process": { execAsync },
  "../../estado/shell": { withPrivilegedPrompt: async (fn: () => unknown) => { dialogos++; return fn() } },
})
const { ejecutarLimpieza } = await import("../../../../ags/servicios/disco/limpieza.ts")
const BINARIO = "/falso/casa/.local/bin/gigishell-almacenamiento"

test("solo se aparta la ventana para lo que abre un diálogo de polkit", async () => {
  sistema.responder = () => `[{"accion":"papelera","estado":"ok","liberado":5,"recuperado":3,"mensaje":""}]`
  await ejecutarLimpieza("papelera")
  assert.equal(dialogos, 0)
  assert.deepEqual(ejecutados.at(-1), [BINARIO, "limpiar", "papelera"])
  await ejecutarLimpieza("cachePaquetesTotal")
  assert.equal(dialogos, 1)
})

test("cualquier fallo del binario acaba en un resultado pintable, nunca en un rechazo", async () => {
  for (const salida of ["", "no es json", "{}", "[]", `[{"estado":"inventado","liberado":"mucho"}]`]) {
    sistema.responder = () => salida
    const r = await ejecutarLimpieza("papelera")
    assert.equal(r.estado, "error", salida)
    assert.equal(r.liberado, 0, salida)
  }
  sistema.responder = () => { throw new Error("no existe el binario") }
  assert.equal((await ejecutarLimpieza("papelera")).estado, "error")
})
