import { onCleanup } from "ags"
import type { Gtk } from "ags/gtk4"
import GLib from "gi://GLib"

export function usarCarrusel() {
  let contenido: Gtk.Widget | null = null
  let espera: number | null = null

  function programar(ms: number, accion: () => void) {
    espera = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      espera = null
      accion()
      return GLib.SOURCE_REMOVE
    })
  }

  onCleanup(() => {
    if (espera !== null) GLib.source_remove(espera)
  })

  function deslizar(paso: -1 | 1, cambiar: () => void) {
    if (espera !== null) return
    const widget = contenido
    if (!widget) {
      cambiar()
      return
    }

    const direccion = paso > 0 ? "next" : "prev"
    const salida = `switch-out-${direccion}`
    const entrada = `switch-enter-${direccion}`
    widget.add_css_class(salida)
    programar(110, () => {
      cambiar()
      widget.remove_css_class(salida)
      widget.add_css_class(entrada)
      // Colocar el contenido al otro lado antes de activar la transición de entrada.
      programar(16, () => {
        widget.remove_css_class(entrada)
        programar(130, () => {})
      })
    })
  }

  return {
    fijarContenido: (widget: Gtk.Widget) => { contenido = widget },
    deslizar,
  }
}
