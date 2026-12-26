// Campo de hora de Franjas y Grupos: acepta lo que se entiende y revierte lo demás.
import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, simular } from "../../../../../servicios/energia/_falsos.ts"

const focos: (() => void)[] = []
class Entry {
  senales: Record<string, () => void> = {}; clases = new Set<string>(); texto: string
  constructor(p: { text: string }) { this.texto = p.text }
  get_text() { return this.texto } set_text(t: string) { this.texto = t; this.senales.changed?.() }
  connect(s: string, f: () => void) { this.senales[s] = f }
  add_css_class(c: string) { this.clases.add(c) } remove_css_class(c: string) { this.clases.delete(c) }
  add_controller() {}
}
simular({
  "gi://GLib": { default: { ...GLib, path_get_basename: (r: string) => r.split("/").at(-1) } },
  "gi://Pango": { default: {} },
  "ags/gtk4": { Gtk: { Entry, EventControllerFocus: class { connect(s: string, f: () => void) { if (s === "leave") focos.push(f) } } } },
  "../../../services/wallpaperThumbs": { loadThumbnails: () => {} },
})
const m = await import("../../../../../../../ags/modulos/orion/components/sections/rice/comunes.ts")

test("normaliza, avisa de lo inválido solo al confirmar con Intro y revierte lo rechazado", () => {
  const confirmadas: string[] = []
  let acepta = true
  const e = m.campoHora("07:00", (h) => (confirmadas.push(h), acepta)) as unknown as Entry
  const escribir = (t: string) => { e.set_text(t); e.senales.activate() }
  escribir("930")
  assert.deepEqual([e.texto, confirmadas], ["09:30", ["09:30"]])
  escribir("09:30")
  assert.equal(confirmadas.length, 1, "sin cambio no se confirma")
  escribir("patata")
  assert.deepEqual([e.texto, e.clases.has("invalida")], ["09:30", true])
  e.set_text("x")
  assert.equal(e.clases.has("invalida"), false)
  acepta = false
  escribir("10")
  assert.deepEqual([e.texto, e.clases.has("invalida")], ["09:30", true])
  e.set_text("99"); e.clases.clear(); focos[0]()
  assert.deepEqual([e.texto, e.clases.size], ["09:30", 0])
})

test("nombre de un fondo sin ruta ni extensión", () => {
  assert.equal(m.nombreDe("/f/playa.de.noche.png"), "playa.de.noche")
})

test("salir del campo con algo a medias devuelve la hora aceptada, sin marcarlo en rojo", () => {
  focos.length = 0
  const e = m.campoHora("07:00", () => true) as unknown as Entry
  e.set_text("cualquier cosa")
  focos.at(-1)!()
  assert.deepEqual([e.texto, e.clases.has("invalida")], ["07:00", false])
})
