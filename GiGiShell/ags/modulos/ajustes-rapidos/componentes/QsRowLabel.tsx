import { Gtk } from "ags/gtk4"
import TextoAcotadoQs from "./TextoAcotadoQs"

// Clúster "icono + columna(nombre + subtítulo)" compartido por la fila de
// dispositivo Bluetooth, la fila de red Wi-Fi o Ethernet y la fila de stream de audio.
// `icon` y `subtitle` se pasan como nodos JSX ya construidos por el caller
// (el icono de Wi-Fi es un box de barras de señal, no un <label>) — el botón
// envolvente, los gestos y el trailing de cada fila se quedan en el caller.
export default function QsRowLabel({ icon, title, titleClass = "qs-wifi-name", subtitle, spacing = 8, valign, cssClasses }: {
  icon: any, title: any, titleClass?: string, subtitle?: any, spacing?: number, valign?: Gtk.Align, cssClasses?: string[]
}) {
  return (
    <box spacing={spacing} valign={valign} cssClasses={cssClasses}>
      {icon}
      <box orientation={Gtk.Orientation.VERTICAL} hexpand>
        <TextoAcotadoQs label={title} cssClasses={[titleClass]} />
        {subtitle}
      </box>
    </box>
  )
}
