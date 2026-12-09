import { Gtk } from "ags/gtk4"

/**
 * Piezas comunes de los formularios del panel (evento y alarma): una fila por dato, con la
 * etiqueta a la izquierda y el campo a la derecha. El aspecto vive en `.cal-form-row` y
 * `.cal-form-etiqueta` (`estilos/_calendario.scss`); las reglas cuelgan de `> .cal-form-row`, así
 * que la fila tiene que ser hija directa de la tarjeta.
 */
export function filaFormulario(titulo: string, ...campos: Gtk.Widget[]): Gtk.Widget {
  return (
    <box cssClasses={["cal-form-row"]} spacing={8}>
      <label cssClasses={["cal-form-label", "cal-form-etiqueta"]} label={titulo} halign={Gtk.Align.START} valign={Gtk.Align.CENTER} />
      {campos}
    </box>
  ) as unknown as Gtk.Widget
}

/** Hueco elástico que empuja los campos siguientes al borde derecho de la fila. */
export function relleno(): Gtk.Widget {
  return (<box hexpand />) as unknown as Gtk.Widget
}
