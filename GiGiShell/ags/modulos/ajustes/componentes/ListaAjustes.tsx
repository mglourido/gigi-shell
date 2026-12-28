import { Gtk } from "ags/gtk4"
import type { Accessor } from "ags"
import TextoInformativo from "./TextoInformativo"
import textos from "../../../textos/ajustes/general.json" with { type: "json" }
import { formatearTexto } from "../../../textos/formatear"

type PropiedadesListaAjustes = {
  children: any
  cantidad?: Accessor<number>
  vacia?: string | Accessor<string>
  alto?: number | Accessor<number>
  expandir?: boolean
  /** Alto de una fila y cuántas se reservan como mínimo. La lista nunca baja de
   *  `filasMinimas * altoFila`, tenga o no tantas entradas: así no cambia de tamaño al filtrar. */
  altoFila?: number
  filasMinimas?: number
  cssClasses?: string[]
  /** El `ScrolledWindow` recién creado, para quien cargue o suelte cosas según lo que se ve. */
  alCrearScroll?: (scroll: Gtk.ScrolledWindow) => void
}

/** Alto mínimo de una lista que llena el espacio (`expandir`): sin suelo, en un panel bajo
 *  GTK la colapsaba a 0 y las filas quedaban cortadas en vez de desplazarse el panel. */
const ALTO_MINIMO_EXPANDIDA = 160

/** Alto de una fila compacta de Ajustes (30 de mínimo + 12 de relleno + separador) cuando la
 *  lista no dice otro. */
const ALTO_FILA_COMPACTA = 44
/** Borde superior e inferior del `ScrolledWindow`. */
const BORDE_LISTA = 2

/** Reserva un alto fijo, o llena el espacio disponible con `expandir`.
 * El buscador y las acciones quedan fuera del scroll.
 * No virtualiza: los catálogos grandes deben entregar solo una página de filas. */
export default function ListaAjustes({
  children, cantidad, vacia, alto = 0, expandir = false, altoFila, filasMinimas = 5, cssClasses = [], alCrearScroll,
}: PropiedadesListaAjustes) {
  // Toda lista reserva al menos `filasMinimas` filas, aunque tenga menos entradas.
  const minimo = (altoFila ?? ALTO_FILA_COMPACTA) * filasMinimas + BORDE_LISTA
  // `alto` llega como número o como `Accessor`; un número se usa tal cual. Antes se envolvía en
  // una función suelta, que gnim NO trata como reactiva: GTK recibía un 0 y la lista quedaba del
  // alto de una fila.
  const altoActual = typeof alto === "number" ? Math.max(alto, minimo) : alto((n) => Math.max(n, minimo))
  const altoMinimoExpandida = Math.max(ALTO_MINIMO_EXPANDIDA, altoFila ? minimo : 0)
  return (
    <box cssClasses={["sp-lista"]} orientation={Gtk.Orientation.VERTICAL} spacing={6} hexpand vexpand={expandir}>
      {cantidad ? <TextoInformativo cssClasses={["sp-lista-resumen"]}
        label={cantidad((n) => formatearTexto(textos.listas.elementos, { cantidad: n }))} /> : <box />}
      <Gtk.ScrolledWindow
        $={(self: Gtk.ScrolledWindow) => alCrearScroll?.(self)}
        cssClasses={["sp-lista-scroll", ...cssClasses]}
        hexpand
        vexpand={expandir}
        minContentHeight={expandir ? altoMinimoExpandida : altoActual}
        maxContentHeight={expandir ? -1 : altoActual}
        propagateNaturalHeight={!expandir}
        propagateNaturalWidth={false}
        hscrollbarPolicy={Gtk.PolicyType.NEVER}
        vscrollbarPolicy={Gtk.PolicyType.AUTOMATIC}
        overlayScrolling={false}
        overflow={Gtk.Overflow.HIDDEN}
      >
        <box orientation={Gtk.Orientation.VERTICAL} hexpand valign={Gtk.Align.START}>
          {vacia && cantidad ? <TextoInformativo cssClasses={["sp-lista-vacia"]}
            label={vacia} visible={cantidad((n) => n === 0)} /> : <box />}
          {children}
        </box>
      </Gtk.ScrolledWindow>
    </box>
  )
}
