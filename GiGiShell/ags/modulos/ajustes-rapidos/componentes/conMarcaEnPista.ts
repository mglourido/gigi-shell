import { onCleanup, type Accessor } from "ags"
import { Gtk } from "ags/gtk4"

/** Medidas por defecto: las de `deslizador-qs` (`estilos/_ajustes-rapidos.scss`). */
const TIRADOR = 10
const ALTO_MARCA = 6
const ANCHO_MARCA = 2

/**
 * Envuelve un `Gtk.Scale` (o una barra de progreso, con `tirador: 0`) en un `Gtk.Overlay` con una
 * raya vertical sobre la pista en `fraccion` (0..1 del recorrido). Se dibuja ENCIMA del relleno: una
 * marca hecha con el degradado de la pista (como la del 100 % del volumen) queda tapada en cuanto el
 * valor la pasa, y la del brillo, donde empieza la atenuación por software, casi siempre está por
 * debajo del valor.
 *
 * La raya cae donde estaría el centro del tirador con ese valor: el tirador recorre el ancho
 * menos su propio diámetro. Con un accessor la raya se mueve con él y `null` la quita (es el punto
 * dulce del volumen); las envolturas se pueden anidar para llevar dos rayas. La usan el brillo y el
 * volumen de Quick Settings, el volumen de Orion y el OSD. Se dibuja solo cuando GTK lo pide y no
 * recibe el ratón.
 */
export default function conMarcaEnPista(
  escala: Gtk.Widget,
  fraccion: number | Accessor<number | null>,
  /** `tirador`: diámetro del círculo (el del Orion es de 9 px). `desfaseY`: px que se baja la raya
   *  cuando el deslizador tiene más margen por arriba que por debajo (el doble del descentrado).
   *  `clase`: clase CSS añadida a la raya, para darle otro color. */
  { tirador = TIRADOR, desfaseY = 0, clase }: { tirador?: number; desfaseY?: number; clase?: string } = {},
): Gtk.Overlay {
  const marca = new Gtk.DrawingArea({
    hexpand: true, valign: Gtk.Align.CENTER, canTarget: false, marginTop: desfaseY,
  })
  marca.set_content_height(ALTO_MARCA)
  marca.set_draw_func((area, cr, ancho, alto) => {
    const valor = typeof fraccion === "number" ? fraccion : fraccion.get()
    if (valor === null) return
    const centro = tirador / 2 + (ancho - tirador) * Math.min(1, Math.max(0, valor))
    // Sin tirador, en los extremos media raya caería fuera del dibujo.
    const x = Math.min(ancho - ANCHO_MARCA, Math.max(0, centro - ANCHO_MARCA / 2))
    const c = area.get_color()
    cr.setSourceRGBA(c.red, c.green, c.blue, c.alpha)
    cr.rectangle(Math.round(x), (alto - ALTO_MARCA) / 2, ANCHO_MARCA, ALTO_MARCA)
    cr.fill()
  })
  marca.add_css_class("marca-pista")
  if (clase) marca.add_css_class(clase)
  if (typeof fraccion !== "number") onCleanup(fraccion.subscribe(() => marca.queue_draw()))
  const envoltura = new Gtk.Overlay({ hexpand: true })
  envoltura.set_child(escala)
  envoltura.add_overlay(marca)
  return envoltura
}
