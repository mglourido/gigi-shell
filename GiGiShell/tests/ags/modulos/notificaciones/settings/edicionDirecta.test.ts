import test from "node:test"
import assert from "node:assert/strict"
import { instalarDobles } from "../rules/dobles.ts"

instalarDobles(
  { "notif-rules.json": { userRules: [{ id: "user.chat", match: { app: { op: "equals", value: "Chat" } }, effects: {} }] } },
  { "../../../estado/shell": `
      import { createState } from "ags"
      const [visible, fijar] = createState(false)
      export const settingsPanelVisible = visible
      export const openSettingsPanel = () => fijar(true)
      globalThis.__cerrarAjustes = () => fijar(false)` },
)

const edicion = await import("../../../../../ags/modulos/notificaciones/settings/edicionDirecta.ts")
const aviso = (extra: Record<string, unknown> = {}, matchedRules: string[] = []) =>
  ({ appName: "Editor", summary: "Guardado", body: "ok", meta: { matchedRules }, ...extra }) as any

test("un aviso del sistema abre su entrada del catálogo aunque case con otras reglas", () => {
  const r = edicion.reglaParaNotificacion(aviso({ event: "usb.conectado" }, ["user.chat"]))
  assert.equal(r.id, "sistema.usb.conectado")
})

test("si ya la gestiona una regla, abre la más prioritaria que no sea del catálogo", () => {
  assert.equal(edicion.reglaParaNotificacion(aviso({}, ["sistema.x", "user.chat", "builtin.system-dunst"])).id, "user.chat")
  assert.equal(edicion.reglaParaNotificacion(aviso({}, ["builtin.system-dunst"])).id, "builtin.system-dunst")
})

test("sin regla (o con una ya borrada, o un aviso sin catalogar) propone una nueva rellena", () => {
  for (const n of [aviso(), aviso({}, ["user.borrada"]), aviso({ event: "mio.sin-catalogar" })]) {
    const r = edicion.reglaParaNotificacion(n)
    assert.equal(r.source, "user")
    assert.equal(r.match.app!.value, "Editor")
    assert.equal(r.match.body!.value, "ok")
  }
  // Una notificación guardada sin `meta` tampoco rompe el botón.
  assert.equal(edicion.reglaParaNotificacion(aviso({ meta: undefined })).source, "user")
})

test("cerrar Ajustes suelta la edición pendiente", () => {
  edicion.abrirEdicionNotificacion(aviso())
  assert.notEqual(edicion.reglaEnEdicion.get(), null)
  ;(globalThis as any).__cerrarAjustes()
  assert.equal(edicion.reglaEnEdicion.get(), null)
})
