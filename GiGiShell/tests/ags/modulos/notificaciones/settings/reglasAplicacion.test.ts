import test from "node:test"
import assert from "node:assert/strict"
import { crearReglaAplicacion, idReglaAplicacion } from "../../../../../ags/modulos/notificaciones/settings/reglasAplicacion.ts"
import { compileRules, evaluate } from "../../../../../ags/modulos/notificaciones/rules/engine.ts"
import { validateRule } from "../../../../../ags/modulos/notificaciones/rules/validate.ts"

const evaluar = (tipo: "bloqueo" | "silencio", app: string, appName: string) => evaluate(
  { appName, summary: "s", body: "", urgency: 2 }, compileRules([crearReglaAplicacion(tipo, app)]), 0)

test("bloquear y silenciar afectan solo a esa aplicación", () => {
  assert.equal(evaluar("bloqueo", "Chat (beta)", "chat (beta)").suppress, true)
  assert.equal(evaluar("bloqueo", "Chat", "Chat 2").suppress, false)
  const silencio = evaluar("silencio", "Chat", "Chat")
  assert.equal(silencio.suppress, false)
  assert.equal(silencio.meta.muteAudio, true)
})

test("el id identifica tipo y aplicación, y cada regla tiene sus propios efectos", () => {
  assert.notEqual(idReglaAplicacion("bloqueo", "a"), idReglaAplicacion("silencio", "a"))
  const una = crearReglaAplicacion("bloqueo", "a")
  assert.equal(una.id, idReglaAplicacion("bloqueo", "a"))
  assert.deepEqual(validateRule(una), [])
  una.effects.suppress = false
  assert.equal(crearReglaAplicacion("bloqueo", "a").effects.suppress, true)
})
