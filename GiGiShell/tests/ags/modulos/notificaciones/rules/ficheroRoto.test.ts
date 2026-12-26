// Un `notif-*.json` con errores puestos a mano no se reescribe nunca: lo que el saneado descarta se
// perdería en el siguiente guardado. El cambio se revierte, sale un aviso y al arreglarlo se relee.
import test from "node:test"
import assert from "node:assert/strict"
import { ILEGIBLE, instalarDobles } from "./dobles.ts"

// Catálogo inventado, con un aviso renombrado.
const catalogo = { categorias: [{ id: "c", nombre: "C", avisos: [
  { id: "red.caida", nombre: "Caída", origen: "r.sh", antes: ["wifi.caida"] },
  { id: "disco.lleno", nombre: "Lleno", origen: "d.sh", efectos: { color: "#f38ba8" } },
] }] }
const roto = () => ({ version: 1, eventos: { "wifi.caida": { suppress: true }, "mio.propio": { color: 4, noHistory: true } } })

const entorno = instalarDobles({ "notif-sistema.json": roto(), "notif-rules.json": ILEGIBLE }, {
  "../../../config/avisos-sistema.json": { json: catalogo },
  "../store.ts": "export const appSettings = { get: () => ({ Chat: { muted: true } }) }",
})
console.warn = console.log = () => {}

const RUTA = "../../../../../ags/modulos/notificaciones/"
const sistema = await import(`${RUTA}rules/sistemaStore.ts`)
const reglas = await import(`${RUTA}rules/rulesStore.ts`)
const { runAppSettingsMigration } = await import(`${RUTA}settings/runMigration.ts`)

const eventos = () => sistema.archivoSistema.get().eventos
const enDisco = (fichero: string) => structuredClone(entorno.disco[fichero]) as any
const avisos = () => entorno.ordenes.splice(0).map((o) => {
  assert.equal(o[0], "notify-send")
  assert.ok(o.includes("string:x-gigishell-event:notificaciones.reglas-sin-guardar"))
  return o.at(-1)!
})
const nueva = { id: "user.nueva", match: { app: { op: "equals", value: "Chat" } }, effects: { suppress: true } }

test("al cargar se aplica lo que se entiende y no se escribe nada, ni la migración de ids", () => {
  assert.deepEqual(eventos(), { "red.caida": { suppress: true }, "mio.propio": { noHistory: true } })
  assert.deepEqual(entorno.guardados, {})
  assert.deepEqual(entorno.ordenes, [], "sin cambios del usuario no hay aviso")
})

test("con el fichero roto, cada cambio se revierte y avisa; el fichero queda como estaba", () => {
  const antes = eventos()
  for (const cambio of [
    () => sistema.alternarSilencio("disco.lleno"),
    () => sistema.fijarEfectosEvento("disco.lleno", { muteAudio: true }),
    () => sistema.restaurarEvento("red.caida"),
  ]) {
    cambio()
    assert.equal(eventos(), antes)
    const [cuerpo, ...otros] = avisos()
    assert.match(cuerpo, /notif-sistema\.json/)
    assert.deepEqual(otros, [], "un aviso por cambio")
  }
  const reglasAntes = reglas.rulesFile.get()
  for (const cambio of [
    () => reglas.upsertUserRule(nueva as any),
    () => reglas.removeUserRule("user.nueva"),
    () => reglas.setBuiltinOverride("builtin.whatsapp", { enabled: false }),
    () => reglas.clearBuiltinOverride("builtin.whatsapp"),
  ]) {
    cambio()
    assert.equal(reglas.rulesFile.get(), reglasAntes)
    const enviados = avisos()
    assert.equal(enviados.length, 1)
    assert.match(enviados[0], /notif-rules\.json/)
  }
  assert.deepEqual(entorno.guardados, {})
  assert.deepEqual(enDisco("notif-sistema.json"), roto())
  assert.equal(entorno.disco["notif-rules.json"], ILEGIBLE)
})

test("la migración de apps silenciadas espera: ni se marca hecha ni repite el aviso", () => {
  runAppSettingsMigration()
  assert.equal(avisos().length, 1)
  assert.equal("notif-migrated.json" in entorno.disco, false)
})

test("al arreglarlo se relee sin reiniciar y el siguiente cambio ya se guarda", () => {
  entorno.disco["notif-sistema.json"] = { version: 1, eventos: { "wifi.caida": { dontShow: true } } }
  sistema.alternarSilencio("disco.lleno")
  // El primer cambio solo relee: se calculó sobre lo que había antes del arreglo.
  assert.equal(avisos().length, 1)
  assert.deepEqual(eventos(), { "red.caida": { dontShow: true } })
  assert.deepEqual(enDisco("notif-sistema.json").eventos, { "red.caida": { dontShow: true } }, "ahora sí migra el id")
  sistema.alternarSilencio("disco.lleno")
  assert.equal(enDisco("notif-sistema.json").eventos["disco.lleno"].suppress, true)

  entorno.disco["notif-rules.json"] = { userRules: [{ ...nueva, id: "user.mano" }], builtinOverrides: {} }
  reglas.removeUserRule("user.mano")
  assert.equal(avisos().length, 1)
  assert.deepEqual(reglas.rulesFile.get().userRules.map((r: any) => r.id), ["user.mano"])
  reglas.upsertUserRule(nueva as any)
  assert.deepEqual(enDisco("notif-rules.json").userRules.map((r: any) => r.id), ["user.mano", "user.nueva"])
  assert.deepEqual(avisos(), [])
  runAppSettingsMigration()
  assert.equal("notif-migrated.json" in entorno.disco, true)
})

test("romperlo con el shell en marcha también lo protege; borrarlo vuelve a fábrica", () => {
  const mano = { userRules: [{ id: "user.sin-match" }], builtinOverrides: {} }
  entorno.disco["notif-rules.json"] = mano
  reglas.upsertUserRule(nueva as any)
  assert.equal(avisos().length, 1)
  assert.deepEqual(entorno.disco["notif-rules.json"], mano)
  delete entorno.disco["notif-rules.json"]
  reglas.upsertUserRule(nueva as any)
  assert.equal(avisos().length, 1)
  assert.deepEqual(reglas.rulesFile.get().userRules, [])
  reglas.upsertUserRule(nueva as any)
  assert.deepEqual(enDisco("notif-rules.json").userRules.map((r: any) => r.id), ["user.nueva"])
})
