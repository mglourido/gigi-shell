// notif-history.json: lo que se ha visto, para crear reglas a partir de ello.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, simular } from "../../../servicios/energia/_falsos.ts"

let guardados = 0
let datos: () => unknown = () => null
let ruta = ""
let conRegla = new Set<string>()
simular({
  ags: { createState }, "gi://GLib": { default: GLib },
  "../estado/persistencia.ts": {
    cargarJson: () => ({}),
    crearGuardadoJsonProgramado: (r: string, _l: string, _ms: number, d: () => unknown) => ((ruta = r), (datos = d), () => guardados++),
  },
  "../rules/rulesStore.ts": { ruleIndex: { get: () => null } },
  "../rules/engine.ts": { evaluate: (e: { appName: string }) => ({ meta: { matchedRules: conRegla.has(e.appName) ? ["r"] : [] } }) },
})
const h = await import("../../../../../ags/modulos/notificaciones/history/historyStore.ts")
const n = (appName: string, summary = "s", reglas: string[] = []) =>
  ({ appName, summary, body: "c", urgency: 1, appIcon: "i", meta: { matchedRules: reglas } }) as any

test("registra, guarda y repetir la misma no crea otra entrada", () => {
  h.recordNotification(n("Chat"))
  h.recordNotification(n("Chat"))
  h.recordNotification(n("Correo"))
  assert.deepEqual(h.historyEntries.get().map((e) => [e.app, e.count]), [["Correo", 1], ["Chat", 2]])
  h.recordNotification(n("Alarma", "s", ["r1"]))
  assert.equal(h.historyEntries.get().length, 2, "lo que ya cubre una regla no se guarda")
  assert.equal(ruta, "/falso/config/gigishell/notif-history.json")
  assert.deepEqual(datos(), { entries: h.historyEntries.get() })
  assert.ok(guardados >= 2)
})

test("limpiar quita lo que ya cubre una regla", () => {
  conRegla = new Set(["Chat"])
  const antes = guardados
  h.cleanHistory()
  assert.equal(guardados, antes + 1, "lo quitado también se quita del disco")
  assert.deepEqual(h.historyEntries.get().map((e) => e.app), ["Correo"])
})

test("vaciar escribe, y vaciar un historial vacío no", () => {
  const conEntradas = guardados
  h.clearHistory()
  assert.equal(guardados, conEntradas + 1)
  const antes = guardados
  h.clearHistory()
  assert.deepEqual([h.historyEntries.get(), guardados], [[], antes])
})
