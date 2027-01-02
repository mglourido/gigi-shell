import test from "node:test"
import assert from "node:assert/strict"
import { instalarDobles } from "./dobles.ts"

// Catálogo de prueba.
const catalogo = { categorias: [{ id: "c", nombre: "C", avisos: [
  { id: "red.caida", nombre: "Caída", origen: "r.sh", efectos: { popupMs: 3000 } },
  { id: "red.vuelta", nombre: "Vuelta", origen: "r.sh", anula: ["red.caida"] },
  { id: "disco.lleno", nombre: "Lleno", origen: "d.sh", efectos: { color: "#f38ba8" } },
] }] }

const entorno = instalarDobles({
  "notif-sistema.json": { version: 1, eventos: {
    "red.caida": { suppress: true },
    "red.vuelta": { dontShow: true },
    "disco.lleno": null,
    "mio.propio": { noHistory: true },
  } },
}, { "../../../config/avisos-sistema.json": { json: catalogo } })
console.warn = () => {}

const sistema = await import("../../../../../ags/modulos/notificaciones/rules/sistemaStore.ts")
const { anulaA } = await import("../../../../../ags/modulos/notificaciones/rules/catalogoSistema.ts")
const eventos = () => sistema.archivoSistema.get().eventos
const guardado = () => (entorno.disco["notif-sistema.json"] as any).eventos

test("los efectos se cargan por id vigente sin reescribir el archivo", () => {
  assert.deepEqual(anulaA("red.vuelta"), ["red.caida"])
  assert.deepEqual(eventos(), {
    "red.caida": { suppress: true }, "red.vuelta": { dontShow: true }, "mio.propio": { noHistory: true },
  })
  assert.deepEqual(entorno.guardados, {})
})

test("la entrada del usuario sustituye a los efectos de fábrica, sin fundirse", () => {
  assert.deepEqual(sistema.efectosEvento("red.caida"), { suppress: true })
  assert.deepEqual(sistema.efectosEvento("disco.lleno"), { color: "#f38ba8" })
  assert.deepEqual(sistema.efectosEvento("no.existe"), {})
  assert.equal(sistema.reglaDeEvento("no.existe"), undefined)
  assert.deepEqual(sistema.reglaDeEvento("red.caida")!.match, { event: { op: "equals", value: "red.caida" } })
  assert.equal(sistema.reglasSistema().length, 3)
})

test("silenciar y volver a activar deja el fichero como estaba", () => {
  sistema.alternarSilencio("disco.lleno")
  assert.deepEqual(guardado()["disco.lleno"], { color: "#f38ba8", suppress: true })
  sistema.alternarSilencio("disco.lleno")
  assert.equal("disco.lleno" in guardado(), false)
  assert.equal(sistema.eventoPersonalizado("disco.lleno"), false)
})

test("quitar todos los efectos de fábrica se guarda; restaurar los devuelve", () => {
  sistema.fijarEfectosEvento("disco.lleno", { suppress: false, conditions: [] })
  assert.deepEqual(guardado()["disco.lleno"], {})
  assert.deepEqual(sistema.efectosEvento("disco.lleno"), {})
  sistema.restaurarEvento("disco.lleno")
  assert.deepEqual(sistema.efectosEvento("disco.lleno"), { color: "#f38ba8" })
})

test("las listas con contenido se guardan y las vacías no", () => {
  sistema.fijarEfectosEvento("disco.lleno", { conditions: ["superseded"], suppress: false })
  assert.deepEqual(guardado()["disco.lleno"], { conditions: ["superseded"] })
  sistema.restaurarEvento("disco.lleno")
})
