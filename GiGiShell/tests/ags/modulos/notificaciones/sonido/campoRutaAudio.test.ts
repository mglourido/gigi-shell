// Campo de ruta de audio de reglas y alarmas: avisa de lo que no existe y solo prueba algo escrito.
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../../../servicios/energia/_falsos.ts"

const hechos: any[] = []
class Widget {
  visible = true; sensible = true; texto = ""; senales: Record<string, () => void> = {}
  constructor(p: { text?: string } = {}) { this.texto = p.text ?? ""; hechos.push(this) }
  get_text() { return this.texto }
  connect(s: string, f: () => void) { this.senales[s] = f }
  set_visible(v: boolean) { this.visible = v } set_sensitive(v: boolean) { this.sensible = v }
  set_css_classes() {} set_placeholder_text() {} set_child() {} append() {}
}
class Entry extends Widget {} class Label extends Widget {} class Button extends Widget {} class Box extends Widget {}
const probados: string[] = []
simular({
  "ags/gtk4": { Gtk: { Entry, Label, Button, Box, Align: {}, Orientation: {} } },
  "./reproductor.ts": { existeAudio: (r: string) => r === "/a.ogg", reproducirArchivo: (r: string) => probados.push(r) },
})
const { crearCampoRutaAudio } = await import("../../../../../ags/modulos/notificaciones/sonido/CampoRutaAudio.ts")

test("vacío no avisa ni deja probar; con ruta inexistente avisa; recorta lo escrito", () => {
  const cambios: string[] = []
  const campo = crearCampoRutaAudio({ marcador: "", etiquetaProbar: "", ayudaProbar: "", avisoNoExiste: "", alCambiar: (r) => cambios.push(r) })
  const [entrada, aviso, probar] = [Entry, Label, Button].map((C) => hechos.find((w) => w instanceof C))
  assert.deepEqual([campo.obtener(), aviso.visible, probar.sensible], ["", false, false])
  probar.senales.clicked()
  entrada.texto = "  /no.ogg "; entrada.senales.changed()
  assert.deepEqual([campo.obtener(), aviso.visible, probar.sensible], ["/no.ogg", true, true])
  entrada.texto = "/a.ogg"; entrada.senales.changed()
  assert.equal(aviso.visible, false)
  probar.senales.clicked()
  assert.deepEqual([probados, cambios], [["/a.ogg"], ["/no.ogg", "/a.ogg"]])
})
