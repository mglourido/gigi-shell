import { Gtk } from "ags/gtk4"

/** Alto máximo del contenido de una lista de sección antes de desplazar. Con el
 * resto de la vista (cabecera, formulario Wi-Fi) el panel sigue cabiendo en una
 * pantalla de 768 px lógicos. */
const ALTO_MAXIMO_LISTA = 360

/** Lista con altura natural, limitada para que el contenido quepa en pantalla. */
export default function ListaDesplazableQs({ children, ...propiedades }: { children: any; [p: string]: any }) {
  return (
    <Gtk.ScrolledWindow
      {...propiedades}
      cssClasses={["qs-wifi-list-scroll"]}
      hscrollbarPolicy={Gtk.PolicyType.NEVER}
      vscrollbarPolicy={Gtk.PolicyType.AUTOMATIC}
      propagateNaturalHeight
      maxContentHeight={ALTO_MAXIMO_LISTA}
      vexpand
    >
      {children}
    </Gtk.ScrolledWindow>
  )
}
