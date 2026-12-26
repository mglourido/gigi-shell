import test from "node:test"
import assert from "node:assert/strict"
import { instalarDobles } from "../rules/dobles.ts"

const entorno = instalarDobles(
  { "notif-rules.json": { userRules: [{ id: "user.previa", match: {}, effects: { noHistory: true } }] } },
  { "../store.ts": "export const appSettings = { get: () => globalThis.__ajustes }" },
)
;(globalThis as any).__ajustes = {
  "Chat": { muted: true }, "Juego.exe (x64)": { muted: true, color: "#fff" },
  "Correo": { muted: false }, "Vieja": { importance: "low" }, "Rota": null,
}
console.log = () => {}

const { migrateAppSettingsToRules } = await import("../../../../../ags/modulos/notificaciones/settings/migration.ts")
const { sanearReglasUsuario } = await import("../../../../../ags/modulos/notificaciones/estado/saneado.ts")
const { runAppSettingsMigration } = await import("../../../../../ags/modulos/notificaciones/settings/runMigration.ts")
const almacen = await import("../../../../../ags/modulos/notificaciones/rules/rulesStore.ts")

test("cada app silenciada pasa a una regla que el almacén acepta sin perder nada", () => {
  const reglas = migrateAppSettingsToRules((globalThis as any).__ajustes)
  assert.deepEqual(reglas.map((r) => r.match.app!.value), ["Chat", "Juego.exe (x64)"])
  assert.deepEqual(reglas.map((r) => [r.enabled, r.source, r.effects.suppress]), Array(2).fill([true, "user", true]))
  const descartes: string[] = []
  assert.deepEqual(sanearReglasUsuario(reglas, descartes), reglas)
  assert.deepEqual(descartes, [])
  assert.deepEqual(migrateAppSettingsToRules({}), [])
})

test("la migración corre una sola vez y conserva las reglas que ya había", () => {
  runAppSettingsMigration()
  const ids = () => almacen.rulesFile.get().userRules.map((r) => r.id)
  assert.deepEqual(ids(), ["user.previa", "user.mute.Chat", "user.mute.Juego.exe (x64)"])
  assert.equal((entorno.disco["notif-migrated.json"] as any).count, 2)
  // Si el usuario borra una regla migrada, el siguiente arranque no la resucita.
  almacen.removeUserRule("user.mute.Chat")
  runAppSettingsMigration()
  assert.deepEqual(ids(), ["user.previa", "user.mute.Juego.exe (x64)"])
})
