import { Gtk } from "ags/gtk4"
import TituloSubseccion from "./TituloSubseccion"

type PropiedadesTarjetaAjustes = {
  titulo: any
  icono: string
  children: any
  cssClasses?: string[]
  visible?: any
  /** Widget opcional a la derecha del título: un estado de la tarjeta, no un ajuste. */
  detalle?: any
}

/** Tarjeta compartida para agrupar ajustes relacionados bajo un encabezado.
 *  `overflow` HIDDEN: GTK no recorta a las esquinas redondeadas lo que pintan los hijos
 *  (fondo de la cabecera, hover de las filas), y asomaba un cuadrado por cada esquina.
 *  Los desplegables no se ven afectados: se dibujan en el `Gtk.Overlay` de la sección,
 *  fuera de la tarjeta, y los popovers son superficies aparte. */
export default function TarjetaAjustes({
  titulo,
  icono,
  children,
  cssClasses = [],
  visible = true,
  detalle,
}: PropiedadesTarjetaAjustes) {
  return (
    <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["dev-card", ...cssClasses]} visible={visible}
      overflow={Gtk.Overflow.HIDDEN}>
      <box spacing={8} cssClasses={["dev-card-header"]}>
        <label cssClasses={["dev-card-icon"]} label={icono} />
        {/* Con `detalle` el título no envuelve: el mínimo de una etiqueta que envuelve es de un carácter
            (WORD_CHAR) y el detalle, que se expande, lo dejaba partido («Autoli-/mpieza»). */}
        <TituloSubseccion label={titulo} halign={Gtk.Align.START} wrap={detalle === undefined} />
        {detalle ?? <box />}
      </box>
      {children}
    </box>
  )
}
