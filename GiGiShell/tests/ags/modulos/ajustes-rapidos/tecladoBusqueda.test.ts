import assert from "node:assert/strict"
import test from "node:test"
import { simular } from "../../servicios/energia/_falsos.ts"

class Entrada {
  text = ""
  posicion = 0
  enfocada = false
  set_position(posicion: number) { this.posicion = posicion }
  grab_focus() { this.enfocada = true }
}

simular({
  "ags/gtk4": {
    Gtk: { Entry: Entrada },
    Gdk: { KEY_BackSpace: 8, keyval_to_unicode: (keyval: number) => keyval >= 0x20 && keyval < 0xff00 ? keyval : 0 },
  },
})

const { handleSearchSectionKey } = await import("../../../../ags/modulos/ajustes-rapidos/tecladoBusqueda.ts")

function controlador(foco: unknown = null) {
  return { get_widget: () => ({ get_root: () => ({ get_focus: () => foco }) }) } as any
}

test("teclear filtra, retroceso borra un carácter y ambos llevan el foco al buscador", () => {
  const entrada = new Entrada()
  const teclas = controlador()

  assert.equal(handleSearchSectionKey(teclas, entrada as any, "w".codePointAt(0)!, 0), true)
  assert.deepEqual([entrada.text, entrada.posicion, entrada.enfocada], ["w", -1, true])
  entrada.text = "wifi"
  entrada.enfocada = false
  assert.equal(handleSearchSectionKey(teclas, entrada as any, 8, 0), true)
  assert.deepEqual([entrada.text, entrada.posicion, entrada.enfocada], ["wif", -1, true])
})

test("no intercepta texto de otro campo, modificadores ni teclas de control", () => {
  const entrada = new Entrada()
  entrada.text = "wifi"
  const editar = new Entrada()

  assert.equal(handleSearchSectionKey(controlador(editar), entrada as any, 120, 0), false)
  assert.equal(handleSearchSectionKey(controlador(), entrada as any, 120, 4), false)
  assert.equal(handleSearchSectionKey(controlador(), entrada as any, 120, 8), false)
  assert.equal(handleSearchSectionKey(controlador(), entrada as any, 120, 0x4000000), false)
  assert.equal(handleSearchSectionKey(controlador(), entrada as any, 0, 0), false)
  assert.equal(entrada.text, "wifi")
})
