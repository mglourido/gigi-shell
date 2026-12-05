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
  /** Con `expandir`: alto de una fila y cuántas se reservan como mínimo. La lista nunca baja de
   *  `filasMinimas * altoFila`, tenga o no tantas entradas: así no cambia de tamaño al filtrar. */
  altoFila?: number
  filasMinimas?: number
  cssClasses?: string[]
}

/** Alto mínimo de una lista que llena el espacio (`expandir`): sin suelo, en un panel bajo
 *  GTK la colapsaba a 0 y las filas quedaban cortadas en vez de desplazarse el panel. */
const ALTO_MINIMO_EXPANDIDA = 160

/** Reserva un alto fijo, o llena el espacio disponible con `expandir`.
 * El buscador y las acciones quedan fuera del scroll.
 * No virtualiza: los catálogos grandes deben entregar solo una página de filas. */
export default function ListaAjustes({
  children, cantidad, vacia, alto = 176, expandir = false, altoFila = 0, filasMinimas = 5, cssClasses = [],
}: PropiedadesListaAjustes) {
  const altoActual = typeof alto === "number" ? () => alto : alto
  const altoMinimoExpandida = Math.max(ALTO_MINIMO_EXPANDIDA, altoFila * filasMinimas)
  return (
    <box cssClasses={["sp-lista"]} orientation={Gtk.Orientation.VERTICAL} spacing={6} hexpand vexpand={expandir}>
      {cantidad ? <TextoInformativo cssClasses={["sp-lista-resumen"]}
        label={cantidad((n) => formatearTexto(textos.listas.elementos, { cantidad: n }))} /> : <box />}
      <Gtk.ScrolledWindow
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
