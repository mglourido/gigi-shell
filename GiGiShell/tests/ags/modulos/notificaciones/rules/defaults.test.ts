import test from "node:test"
import assert from "node:assert/strict"
import { BUILTIN_RULES } from "../../../../../ags/modulos/notificaciones/rules/defaults.ts"
import { compileRules, evaluate } from "../../../../../ags/modulos/notificaciones/rules/engine.ts"
import type { NotifInput, NotifRule } from "../../../../../ags/modulos/notificaciones/rules/types.ts"

const DOS_DIAS = 2 * 86_400_000
const evaluar = (n: Partial<NotifInput>, extra: NotifRule[] = []) => evaluate(
  { appName: "Sistema", summary: "", body: "", urgency: 1, ...n }, compileRules([...BUILTIN_RULES, ...extra]), 0)

test("una notificación sin título ni cuerpo no la toca ninguna predefinida", () => {
  const r = evaluar({})
  assert.equal(r.suppress, false)
  assert.deepEqual(r.meta.matchedRules, [])
})

test("el aviso de captura de una app se descarta; el del propio escritorio, no", () => {
  assert.equal(evaluar({ appName: "Grabador", summary: "Captura guardada" }).suppress, true)
  const propia = evaluar({ appName: "Escritorio", summary: "Captura guardada", source: "system" })
  assert.equal(propia.suppress, false)
  assert.equal(propia.meta.style, "dunst")
})

test("WhatsApp, en cualquiera de sus nombres, dura dos días en el panel", () => {
  for (const appName of ["WhatsApp", "whatsapp-for-linux", "ZapZap WhatsApp"]) {
    assert.equal(evaluar({ appName, summary: "Ana" }).meta.expiresAt, DOS_DIAS, appName)
  }
})

test("los fallos se limpian al reiniciar y la batería baja se retira sola", () => {
  assert.equal(evaluar({ summary: "App crash" }).meta.clearOnBoot, true)
  assert.equal(evaluar({ body: "core dumped (coredump)" }).meta.clearOnBoot, true)
  const bateria = evaluar({ appName: "Móvil", summary: "Batería baja" }).meta
  assert.equal(bateria.lifetime, "flash")
  assert.deepEqual(bateria.conditions, ["battery-resolved"])
})

test("una regla del usuario puede sacar del estilo Dunst a un aviso del sistema", () => {
  const propia: NotifRule = {
    id: "u", name: "u", enabled: true, priority: 100, source: "user",
    match: { app: { op: "equals", value: "USB" } }, effects: { style: "default" },
  }
  assert.equal(evaluar({ appName: "USB", source: "system" }, [propia]).meta.style, "default")
})

test("las predefinidas vienen encendidas; reinicio y batería se limpian al reiniciar", () => {
  assert.deepEqual(BUILTIN_RULES.filter((r) => !r.enabled || r.source !== "builtin"), [])
  assert.equal(evaluar({ summary: "Reboot required" }).meta.clearOnBoot, true)
  assert.equal(evaluar({ appName: "Batería", summary: "Cargada" }).meta.clearOnBoot, true)
})
