import { Gtk } from "ags/gtk4"
import Pango from "gi://Pango"
import PangoCairo from "gi://PangoCairo"

/**
 * Un texto corto (iniciales del avatar, glifo de Nerd Font de una portada vacía) centrado por la
 * TINTA y no por la caja del texto. Sirve para cualquier texto de una sola línea dentro de una caja
 * de tamaño fijo; los glifos de Nerd Font desbordan su avance, así que sin esto salen desplazados.
 *
 * Un `Gtk.Label` centra su caja lógica (ascendente + descendente de la fuente), y las mayúsculas
 * no ocupan esa caja por igual: no tienen descendentes, así que quedan por encima del centro, y
 * cuánto depende de la fuente y del redondeo de sus métricas a píxel. Medido con la fuente del
 * sistema (Adwaita Sans 10 px negrita) dentro del círculo de 28 px: las letras caían ~1,5 px por
 * encima del centro y ~0,5 px a la izquierda. Ningún `yalign`, `padding` ni `line-height` lo
 * arregla de forma estable, porque el desfase cambia con la fuente. Aquí se mide el rectángulo de
 * tinta del propio layout y se coloca ese rectángulo en el centro, sea cual sea la fuente.
 *
 * Tamaño, color y peso de la fuente salen del CSS del contenedor (se heredan), así que el aspecto
 * lo siguen decidiendo `.qs-avatar` y `.account-avatar.fallback`. Solo se dibuja cuando GTK lo
 * pide: sin animaciones ni temporizadores.
 */
export default function TextoCentradoPorTinta(
  { texto, cssClasses = [] }: { texto: string; cssClasses?: string[] },
): Gtk.DrawingArea & { texto: string } {
  // Sin tamaño propio, el área solo llena su caja si se EXPANDE. Esa expansión sube por todos
  // los padres (estiraba la tarjeta de Ajustes > Cuenta hasta llenar el panel), así que el
  // contenedor la corta con `hexpand`/`vexpand` explícitos en `false`
  // (`AvatarPerfil.tsx`, `franjaInicio.tsx`): un widget con la expansión fijada ya no hereda la de sus hijos.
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
