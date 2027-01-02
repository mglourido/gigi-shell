import { Gtk } from "ags/gtk4"

// Patrón compartido de estado vacío. Las clases de estilo llegan por props para
// que cada panel conserve su propio tema; devuelve Gtk.Widget para admitir uso
// declarativo e imperativo.
export default function EmptyState({
  icon,
  title,
  subtitle,
  iconClass,
  titleClass,
  subClass,
  wrapClass,
  spacing = 8,
  vexpand,
  visible,
}: {
  icon: string
  title: string
  subtitle?: string
  iconClass: string
  titleClass: string
  subClass?: string
  wrapClass: string
  spacing?: number
  vexpand?: boolean
  visible?: any
}): Gtk.Widget {
  return (
    <box
      orientation={Gtk.Orientation.VERTICAL}
      spacing={spacing}
      valign={Gtk.Align.CENTER}
      halign={Gtk.Align.CENTER}
      vexpand={vexpand}
      visible={visible}
      cssClasses={[wrapClass]}
    >
      <label cssClasses={[iconClass]} label={icon} />
      <label cssClasses={[titleClass]} label={title} />
      {subtitle && <label cssClasses={[subClass!]} label={subtitle} />}
    </box>
  ) as unknown as Gtk.Widget
}
