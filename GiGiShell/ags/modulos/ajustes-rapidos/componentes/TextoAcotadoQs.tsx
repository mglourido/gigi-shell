import { Gtk } from "ags/gtk4"
import Pango from "gi://Pango"

type PropiedadesTextoAcotadoQs = {
  label: any
  xalign?: number
  [propiedad: string]: any
}

/**
 * El texto ocupa el hueco de su fila y, **solo si no cabe y se corta con elipsis**, enseña el
 * nombre completo en un tooltip. Si cabe entero, un tooltip repetiría lo que ya se lee. Se decide
 * al consultarlo (`query-tooltip`, o sea al pasar el ratón) con `is_ellipsized()` del layout de
 * Pango, que refleja la última asignación de tamaño: sin temporizadores ni medidas por adelantado.
 */
export default function TextoAcotadoQs({ label, xalign = 0, ...propiedades }: PropiedadesTextoAcotadoQs) {
  return (
    <label
      {...propiedades}
      label={label}
      $={(texto: Gtk.Label) => {
        texto.set_has_tooltip(true)
        texto.connect("query-tooltip", (_w, _x, _y, _teclado, tooltip) => {
          if (!texto.get_layout().is_ellipsized()) return false
          tooltip.set_text(texto.get_label())
          return true
        })
      }}
      hexpand
      halign={Gtk.Align.FILL}
      xalign={xalign}
      singleLineMode
      ellipsize={Pango.EllipsizeMode.END}
      // Acotar el ancho NATURAL evita que el nombre ensanche el panel. FILL
      // permite usar todo el ancho asignado, sin truncar antes de llegar al borde.
      maxWidthChars={1}
    />
  )
}
