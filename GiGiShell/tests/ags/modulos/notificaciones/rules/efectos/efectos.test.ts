import test from "node:test"
import assert from "node:assert/strict"
import { EFECTOS } from "../../../../../../ags/modulos/notificaciones/rules/efectos/index.ts"
import { condicion, CONDICIONES, condicionesEditables } from "../../../../../../ags/modulos/notificaciones/rules/condiciones/index.ts"
import { BUILTIN_RULES } from "../../../../../../ags/modulos/notificaciones/rules/defaults.ts"
import { validateRule } from "../../../../../../ags/modulos/notificaciones/rules/validate.ts"
import { compileRules, evaluate } from "../../../../../../ags/modulos/notificaciones/rules/engine.ts"
import { sanearEfectos } from "../../../../../../ags/modulos/notificaciones/estado/saneado.ts"
import { summarizeRule } from "../../../../../../ags/modulos/notificaciones/settings/ruleFactory.ts"

/** Un valor válido de cada efecto: un efecto nuevo tiene que apuntarse aquí. */
const EJEMPLOS: Record<string, unknown> = {
  lifetime: "timed", clearOnBoot: true, ttlMs: 60_000, popupMs: 3000, suppress: true, dontShow: true,
  muteAudio: true, noHistory: true, soundFile: "/sonidos/aviso.oga", color: "#89b4fa", style: "dunst",
  dedupKey: "app", rewrite: { appName: "", summary: "{app}" }, conditions: ["battery-resolved"],
}

test("cada efecto del registro sobrevive al saneado, se valida y llega a donde dice", () => {
  assert.deepEqual(EFECTOS.map((e) => e.clave).sort(), Object.keys(EJEMPLOS).sort())
  const descartes: string[] = []
  assert.deepEqual(sanearEfectos(EJEMPLOS, descartes), EJEMPLOS)
  assert.deepEqual(descartes, [])
  assert.deepEqual(validateRule({ match: {}, effects: EJEMPLOS } as any), [])

  const todo = evaluate(
    { appName: "A", summary: "s", body: "", urgency: 1 },
    compileRules([{ id: "t", name: "t", enabled: true, priority: 1, source: "user", match: {}, effects: EJEMPLOS as any }]),
    0,
  )
  for (const def of EFECTOS) {
    if (def.destino === "motor") continue
    const donde = (def.destino === "meta" ? todo.meta : todo) as unknown as Record<string, unknown>
    assert.deepEqual(donde[def.clave], EJEMPLOS[def.clave], def.clave)
  }
})

test("un valor de otro tipo se descarta en vez de llegar al motor o al editor", () => {
  const descartes: string[] = []
  const malos = Object.fromEntries(EFECTOS.map((e) => [e.clave, e.clave === "conditions" ? "x" : 7.5]))
  const limpios = sanearEfectos(malos, descartes)
  assert.deepEqual(Object.keys(limpios).sort(), ["popupMs", "ttlMs"])
  assert.equal(descartes.length, EFECTOS.length - 2)
})

test("el resumen y los textos del editor no tienen huecos", () => {
  const texto = summarizeRule({ match: {}, effects: EJEMPLOS } as any)
  assert.doesNotMatch(texto, /undefined|\{\{|NaN|object Object/)
  for (const def of EFECTOS) {
    const editor = def.editor as Record<string, unknown>
    const rotulo = editor.titulo ?? editor.etiqueta
    if (def.editor.tipo !== "reescritura") assert.equal(typeof rotulo, "string", def.clave)
    if (def.editor.tipo === "opciones") {
      for (const o of def.editor.opciones) assert.ok(o.etiqueta, def.clave)
    }
  }
})

test("las predefinidas solo usan efectos y condiciones que existen", () => {
  for (const regla of BUILTIN_RULES) {
    assert.deepEqual(sanearEfectos(regla.effects), regla.effects, regla.id)
    assert.deepEqual(validateRule(regla), [], regla.id)
    for (const id of regla.effects.conditions ?? []) assert.ok(condicion(id), regla.id)
    assert.ok(regla.name && regla.priority < 100, regla.id)
  }
  assert.equal(new Set(BUILTIN_RULES.map((r) => r.id)).size, BUILTIN_RULES.length)
  assert.equal(new Set(CONDICIONES.map((c) => c.id)).size, CONDICIONES.length)
  assert.ok(condicionesEditables().every((c) => c.etiqueta))
})
