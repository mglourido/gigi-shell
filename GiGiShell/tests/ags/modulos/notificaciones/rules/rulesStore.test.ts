import test from "node:test"
import assert from "node:assert/strict"
import { instalarDobles } from "./dobles.ts"

const entorno = instalarDobles({
  "notif-rules.json": {
    userRules: [
      { id: "user.ok", name: "Editor", match: { app: { op: "equals", value: "Editor" } }, effects: { muteAudio: true } },
      // Editada a mano y rota: sin `match`. No puede tumbar la carga ni arrastrar a las demás.
      { id: "user.rota", effects: { suppress: true } },
      null,
      { id: "user.efecto", match: { app: { op: "equals", value: "Otra" } }, effects: { color: 5, dontShow: true } },
    ],
    builtinOverrides: { "builtin.whatsapp": { effects: { color: "#a6e3a1" } } },
  },
})
// La carga avisa por consola de lo descartado: aquí es lo esperado.
console.warn = () => {}

const almacen = await import("../../../../../ags/modulos/notificaciones/rules/rulesStore.ts")
const sistema = await import("../../../../../ags/modulos/notificaciones/rules/sistemaStore.ts")
const { evaluate } = await import("../../../../../ags/modulos/notificaciones/rules/engine.ts")

const evaluar = (appName: string, extra: Record<string, unknown> = {}) =>
  evaluate({ appName, summary: "Hola", body: "", urgency: 1, ...extra }, almacen.ruleIndex.get(), 1000)
const regla = (id: string) => almacen.allRules().find((r) => r.id === id)
const guardado = () => entorno.disco["notif-rules.json"] as any

test("la carga descarta las reglas rotas y conserva las demás", () => {
  assert.deepEqual(almacen.rulesFile.get().userRules.map((r) => r.id), ["user.ok", "user.efecto"])
  assert.deepEqual(regla("user.efecto")!.effects, { dontShow: true })
  assert.equal(evaluar("editor").meta.muteAudio, true)
  // Cargar no reescribe el fichero del usuario.
  assert.equal(entorno.guardados["notif-rules.json"], undefined)
  // Con errores tampoco se guarda encima (ver `ficheroRoto.test.ts`): los tests de abajo
  // parten del fichero ya arreglado a mano, que el primer cambio relee.
  entorno.disco["notif-rules.json"] = {
    userRules: [guardado().userRules[0], { ...guardado().userRules[3], effects: { dontShow: true } }],
    builtinOverrides: guardado().builtinOverrides,
  }
  almacen.clearBuiltinOverride("builtin.whatsapp")
  assert.equal(entorno.guardados["notif-rules.json"], undefined)
})

test("un override se funde sobre la predefinida sin perder lo de fábrica", () => {
  const { meta } = evaluar("WhatsApp")
  assert.equal(meta.color, "#a6e3a1")
  assert.equal(meta.lifetime, "timed")
})

test("activar o desactivar una predefinida no borra su personalización", () => {
  // Lo que hace el interruptor de la pestaña Reglas: solo manda `enabled`.
  almacen.setBuiltinOverride("builtin.whatsapp", { enabled: false })
  assert.equal(evaluar("WhatsApp").meta.lifetime, "persistent")
  almacen.setBuiltinOverride("builtin.whatsapp", { enabled: true })
  assert.equal(evaluar("WhatsApp").meta.color, "#a6e3a1")
  assert.deepEqual(guardado().builtinOverrides["builtin.whatsapp"].effects, { color: "#a6e3a1" })
})

test("guardar desde el editor sustituye los campos que manda, y revertir vuelve a fábrica", () => {
  almacen.setBuiltinOverride("builtin.whatsapp", { effects: { muteAudio: true } })
  assert.equal(evaluar("WhatsApp").meta.color, undefined)
  assert.equal(evaluar("WhatsApp").meta.muteAudio, true)
  almacen.clearBuiltinOverride("builtin.whatsapp")
  assert.equal(evaluar("WhatsApp").meta.muteAudio, false)
  assert.equal("builtin.whatsapp" in guardado().builtinOverrides, false)
})

test("añadir, sustituir y borrar una regla actualiza el índice y el fichero", () => {
  const nueva = {
    id: "user.nueva", name: "Chat", enabled: true, priority: 100, source: "user" as const,
    match: { app: { op: "equals" as const, value: "Chat" } }, effects: { suppress: true },
  }
  almacen.upsertUserRule(nueva)
  assert.equal(evaluar("Chat").suppress, true)
  almacen.upsertUserRule({ ...nueva, effects: {} })
  assert.equal(evaluar("Chat").suppress, false)
  assert.equal(guardado().userRules.filter((r: any) => r.id === "user.nueva").length, 1)
  almacen.removeUserRule("user.nueva")
  assert.deepEqual(guardado().userRules.map((r: any) => r.id), ["user.ok", "user.efecto"])
})

test("una regla sin `match` válido no entra por la puerta de escritura", () => {
  const antes = almacen.rulesFile.get()
  almacen.upsertUserRule({ id: "user.mala", match: { app: { op: "parecido", value: "x" } } } as any)
  assert.equal(almacen.rulesFile.get(), antes)
})

test("tocar un aviso del sistema cambia el índice sin reescribir las reglas", () => {
  const veces = entorno.guardados["notif-rules.json"]
  sistema.alternarSilencio("usb.conectado")
  assert.equal(evaluar("USB", { event: "usb.conectado", source: "system" }).suppress, true)
  assert.equal(entorno.guardados["notif-rules.json"], veces)
})

test("sustituir la primera regla de la lista no la duplica", () => {
  almacen.upsertUserRule({ ...almacen.rulesFile.get().userRules[0], name: "Renombrada" })
  assert.deepEqual(almacen.rulesFile.get().userRules.map((r) => [r.id, r.name]).slice(0, 1), [["user.ok", "Renombrada"]])
  assert.equal(guardado().userRules.filter((r: any) => r.id === "user.ok").length, 1)
})
