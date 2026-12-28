import { Gdk, Gtk } from "ags/gtk4"
import { desplazamientoSuaveAjustes } from "../preferences"

const DURACION_US = 160_000

export function conectarDesplazamientoSuave(vista: Gtk.ScrolledWindow) {
  const rueda = new Gtk.EventControllerScroll({ flags: Gtk.EventControllerScrollFlags.BOTH_AXES })
  let fotograma: number | null = null
  let ajusteActivo: Gtk.Adjustment | null = null
  let destino = 0
  let ultimaPosicion = 0

  function cancelar() {
    if (fotograma !== null) vista.remove_tick_callback(fotograma)
    fotograma = null
    ajusteActivo = null
  }

  // En burbuja, los controles y listas anidadas reciben la rueda primero.
  rueda.connect("scroll", (controlador, dx, dy) => {
    const animar = desplazamientoSuaveAjustes.get() && vista.get_settings().gtk_enable_animations
    if (!animar || controlador.get_unit() !== Gdk.ScrollUnit.WHEEL) {
      cancelar()
      return false
    }

    if (controlador.get_current_event_state() & Gdk.ModifierType.SHIFT_MASK) [dx, dy] = [dy, dx]
    if ((dx === 0) === (dy === 0)) return false
    const reloj = vista.get_frame_clock()
    if (!reloj) return false

    const horizontal = dx !== 0
    const politica = horizontal ? vista.hscrollbar_policy : vista.vscrollbar_policy
    if (politica === Gtk.PolicyType.NEVER) return false

    const ajuste = horizontal ? vista.get_hadjustment() : vista.get_vadjustment()
    const pagina = ajuste.get_page_size()
    const minimo = ajuste.get_lower()
    const maximo = ajuste.get_upper() - pagina
    if (maximo <= minimo) return false

    const actual = ajuste.get_value()
    // Mismo avance por muesca que Gtk.ScrolledWindow, repartido entre fotogramas.
    const avanceRueda = (horizontal ? dx : dy) * pagina ** (2 / 3)
    const acumular = ajusteActivo === ajuste && actual === ultimaPosicion
      && Math.sign(destino - actual) === Math.sign(avanceRueda)
    const base = acumular ? destino : actual
    const siguiente = Math.max(minimo, Math.min(maximo, base + avanceRueda))
    if (siguiente === base) {
      if (!acumular) cancelar()
      return true
    }

    cancelar()
    ajusteActivo = ajuste
    ultimaPosicion = actual
    destino = siguiente
    const inicio = reloj.get_frame_time()
    fotograma = vista.add_tick_callback((_widget, reloj) => {
      // Un arrastre de la barra o un cambio en el contenido puede mover el ajuste.
      if (desplazamientoSuaveAjustes.get() && ajuste.get_value() === ultimaPosicion) {
        const t = Math.min(1, (reloj.get_frame_time() - inicio) / DURACION_US)
        const avance = 1 - (1 - t) ** 3
        ajuste.set_value(actual + (siguiente - actual) * avance)
        ultimaPosicion = ajuste.get_value()
        if (t < 1) return true
      }

      fotograma = null
      ajusteActivo = null
      return false
    })
    return true
  })

  vista.add_controller(rueda)
  vista.connect("unmap", cancelar)
  return cancelar
}
