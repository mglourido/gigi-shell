import { Gtk } from "ags/gtk4"

/** Medidas por defecto: las de `deslizador-qs` (`estilos/_ajustes-rapidos.scss`). */
const TIRADOR = 10
const ALTO_MARCA = 6
const ANCHO_MARCA = 2

/**
 * Envuelve un `Gtk.Scale` en un `Gtk.Overlay` con una raya vertical sobre la pista en `fraccion`
 * (0..1 del recorrido). Se dibuja ENCIMA del relleno: una marca hecha con el degradado de la pista
 * (como la del 100 % del volumen) queda tapada en cuanto el valor la pasa, y la del brillo, donde
 * empieza la atenuación por software, casi siempre está por debajo del valor.
 *
 * La raya cae donde estaría el centro del tirador con ese valor: el tirador recorre el ancho
 * menos su propio diámetro. La usan el brillo y el volumen de Quick Settings y el volumen de Orion. Se dibuja solo cuando GTK lo pide y no recibe el ratón.
 */
export default function conMarcaEnPista(
  escala: Gtk.Scale,
  fraccion: number,
  /** `tirador`: diámetro del círculo (el del Orion es de 9 px). `desfaseY`: px que se baja la raya
   *  cuando el deslizador tiene más margen por arriba que por debajo (el doble del descentrado). */
  { tirador = TIRADOR, desfaseY = 0 }: { tirador?: number; desfaseY?: number } = {},
): Gtk.Overlay {
  const marca = new Gtk.DrawingArea({
    hexpand: true, valign: Gtk.Align.CENTER, canTarget: false, marginTop: desfaseY,
  })
  marca.set_content_height(ALTO_MARCA)
  marca.set_draw_func((area, cr, ancho, alto) => {
    const x = tirador / 2 + (ancho - tirador) * fraccion - ANCHO_MARCA / 2
    const c = area.get_color()
    cr.setSourceRGBA(c.red, c.green, c.blue, 0.6)
    cr.rectangle(Math.round(x), (alto - ALTO_MARCA) / 2, ANCHO_MARCA, ALTO_MARCA)
    cr.fill()
  })
  marca.add_css_class("marca-pista")
  const envoltura = new Gtk.Overlay({ hexpand: true })
  envoltura.set_child(escala)
  envoltura.add_overlay(marca)
  return envoltura
}
