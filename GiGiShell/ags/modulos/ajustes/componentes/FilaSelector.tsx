import { Gtk } from "ags/gtk4"
import FilaAjuste from "./FilaAjuste"

type PropiedadesFilaSelector = {
  titulo: any
  informacion?: any
  /** El `DisplaySelect` de la fila. */
  children: any
  visible?: any
}

/** Fila de tarjeta con un select a la derecha: título y descripción a la izquierda, como
 *  las filas con interruptor. El select no se estira (`dev-select` fija su ancho mínimo). */
export default function FilaSelector({ titulo, informacion, children, visible }: PropiedadesFilaSelector) {
  return (
    <FilaAjuste titulo={titulo} informacion={informacion} visible={visible}>
      <box cssClasses={["dev-select"]} valign={Gtk.Align.CENTER} hexpand={false}>
        {children}
      </box>
    </FilaAjuste>
  )
}
