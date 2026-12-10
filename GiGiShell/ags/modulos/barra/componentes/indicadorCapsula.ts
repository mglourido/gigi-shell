import { Gtk } from "ags/gtk4"

const CLASE_INDICADOR = "indicador-capsula"
const CLASE_CIERRE = "cierre-capsula"
const CLASE_CAPSULA = "bar-status-pair"
const CLASE_CON_INDICADORES = "con-indicadores"
const CLASE_RAYA_OCULTA = "raya-oculta"

/** Último indicador a la vista en orden de árbol (= de izquierda a derecha) y el botón de cierre. */
function buscarExtremos(raiz: Gtk.Widget, extremos: { ultimo: Gtk.Widget | null; cierre: Gtk.Widget | null }): void {
  for (let hijo = raiz.get_first_child(); hijo; hijo = hijo.get_next_sibling()) {
    if (hijo.has_css_class(CLASE_CIERRE)) extremos.cierre = hijo
    else if (hijo.has_css_class(CLASE_INDICADOR) && hijo.get_mapped()) extremos.ultimo = hijo
    buscarExtremos(hijo, extremos)
  }
}

const bajoElPuntero = (widget: Gtk.Widget | null) =>
  !!widget && (widget.get_state_flags() & Gtk.StateFlags.PRELIGHT) !== 0

function actualizarCapsula(widget: Gtk.Widget): void {
  let capsula: Gtk.Widget | null = widget.get_parent()
  while (capsula && !capsula.has_css_class(CLASE_CAPSULA)) capsula = capsula.get_parent()
  if (!capsula) return
  const extremos = { ultimo: null as Gtk.Widget | null, cierre: null as Gtk.Widget | null }
  buscarExtremos(capsula, extremos)
  const conIndicadores = extremos.ultimo !== null
  // La raya solo separa lo que está en reposo: con el cursor en cualquiera de los dos botones que
  // la rodean (el último indicador o quick settings) se enciende el relleno y la raya sobra.
  const oculta = bajoElPuntero(extremos.ultimo) || bajoElPuntero(extremos.cierre)
  if (conIndicadores) capsula.add_css_class(CLASE_CON_INDICADORES)
  else capsula.remove_css_class(CLASE_CON_INDICADORES)
  if (oculta) capsula.add_css_class(CLASE_RAYA_OCULTA)
  else capsula.remove_css_class(CLASE_RAYA_OCULTA)
}

function vigilar(widget: Gtk.Widget, clase: string): void {
  widget.add_css_class(clase)
  const alCambiar = () => actualizarCapsula(widget)
  widget.connect("map", alCambiar)
  widget.connect("unmap", alCambiar)
  // `state-flags-changed` cubre el hover entrante y saliente, y también el `unset_state_flags`
  // con que `reconciliarRealces()` (Barra.tsx) apaga un hover huérfano.
  widget.connect("state-flags-changed", alCambiar)
}

/**
 * Registra un indicador de la cápsula derecha de la barra. La cápsula lleva `con-indicadores`
 * mientras haya alguno a la vista, que es lo que enciende la raya que la separa de quick settings
 * (`.bar-status-pair` en `estilos/_ajustes-rapidos.scss`): sin indicadores esa raya quedaría suelta
 * en el borde. GTK no avisa de «hay hijos visibles», así que se vigila el `map`/`unmap` de cada
 * indicador, que cubre a la vez que se oculte (`visible`), que su ranura se monte o desmonte y que
 * desaparezca la barra. Solo se recorre el subárbol de la cápsula, y solo cuando cambia algo.
 */
export function registrarIndicadorCapsula(widget: Gtk.Widget): void {
  vigilar(widget, CLASE_INDICADOR)
}

/** Botón de quick settings, el que cierra la cápsula: junto al último indicador, decide `raya-oculta`. */
export function registrarCierreCapsula(widget: Gtk.Widget): void {
  vigilar(widget, CLASE_CIERRE)
}
