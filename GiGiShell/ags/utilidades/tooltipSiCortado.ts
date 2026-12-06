import type { Gtk } from "ags/gtk4"

/**
 * Tooltip con el texto completo de una etiqueta, pero solo si Pango la ha cortado con elipsis: si
 * cabe entera, un tooltip repetiría lo que ya se lee. Se decide al consultarlo (`query-tooltip`,
 * o sea al pasar el ratón) con `is_ellipsized()` del layout, que refleja la última asignación de
 * tamaño: sin temporizadores ni medidas por adelantado. La etiqueta debe tener `ellipsize`.
 */
export function tooltipSiCortado(etiqueta: Gtk.Label, texto: () => string = () => etiqueta.get_label()): void {
  etiqueta.set_has_tooltip(true)
  etiqueta.connect("query-tooltip", (_w, _x, _y, _teclado, tooltip) => {
    if (!etiqueta.get_layout().is_ellipsized()) return false
    tooltip.set_text(texto())
    return true
  })
}
