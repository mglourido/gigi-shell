import { Gtk } from "ags/gtk4"
import Pango from "gi://Pango"
import PangoCairo from "gi://PangoCairo"

/**
 * Centra un texto de una línea por su tinta, no por la caja lógica de Pango. Esto
 * corrige el desplazamiento de mayúsculas y glifos Nerd Font en cajas fijas.
 *
 * El rectángulo de tinta depende de la fuente, así que se mide en cada dibujo.
 * Tamaño, color y peso se heredan del CSS del contenedor; GTK solo lo dibuja cuando
 * el widget lo necesita.
 */
export default function TextoCentradoPorTinta(
  { texto, cssClasses = [] }: { texto: string; cssClasses?: string[] },
): Gtk.DrawingArea & { texto: string } {
  // El área necesita expandirse para llenar su caja; sus contenedores deben fijar
  // `hexpand`/`vexpand` en `false` para que no estire la tarjeta que la contiene.
  const area = new Gtk.DrawingArea({
    cssClasses,
    hexpand: true,
    vexpand: true,
    halign: Gtk.Align.FILL,
    valign: Gtk.Align.FILL,
  }) as Gtk.DrawingArea & { texto: string }

  // El texto puede cambiar después (el icono de volumen pasa de silencio a bajo y alto).
  let actual = texto
  Object.defineProperty(area, "texto", {
    get: () => actual,
    set: (nuevo: string) => { if (nuevo === actual) return; actual = nuevo; area.queue_draw() },
  })

  area.set_draw_func((_area, cr, ancho, alto) => {
    const layout = area.create_pango_layout(actual)
    const [tinta] = layout.get_extents()
    const escala = Pango.SCALE
    const color = area.get_color()

    // La tinta está en coordenadas del layout y su origen no tiene por qué ser (0, 0): se
    // desplaza el layout lo justo para que el centro de la tinta caiga en el centro del área.
    // A píxel entero: en una posición fraccionaria el texto se pinta sin hinting y sale borroso
    // (medio píxel de error en el centro, a cambio de letras nítidas).
    const x = Math.round((ancho - tinta.width / escala) / 2 - tinta.x / escala)
    const y = Math.round((alto - tinta.height / escala) / 2 - tinta.y / escala)

    cr.setSourceRGBA(color.red, color.green, color.blue, color.alpha)
    cr.moveTo(x, y)
    PangoCairo.show_layout(cr, layout)
  })

  return area
}
