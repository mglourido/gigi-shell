import { Gtk } from "ags/gtk4"

/** Alto máximo del contenido de una lista de sección antes de desplazar. Con el
 * resto de la vista (cabecera, formulario Wi-Fi) el panel sigue cabiendo en una
 * pantalla de 768 px lógicos. */
const ALTO_MAXIMO_LISTA = 360

/** Lista desplazable de las secciones de Quick Settings (Wi-Fi, Bluetooth, audio).
 *
 * Antes cada sección ponía su propia `Gtk.ScrolledWindow` sin propagar el alto
 * natural: el visor medía siempre el `min-height` de `.qs-wifi-list-scroll`
 * (180 px) por mucho sitio que hubiera, así que la última fila salía cortada por
 * la mitad, la ficha de info de una red se abría fuera de la vista y las filas
 * altas del audio (cuatro deslizadores) no cabían ni una entera. Ahora la lista
 * crece con su contenido y solo desplaza pasado `ALTO_MAXIMO_LISTA`; el
 * `min-height` del CSS queda como suelo para que el panel no se encoja mientras
 * llega la primera lectura. */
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
