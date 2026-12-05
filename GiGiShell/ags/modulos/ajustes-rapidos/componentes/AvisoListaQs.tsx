import { Gtk } from "ags/gtk4"
import Pango from "gi://Pango"

/** Texto en blanco que ocupa el sitio de una lista vacía o no disponible
 * («El Wi-Fi está desactivado», «No se encontraron dispositivos»…).
 *
 * Envuelve en vez de acortarse con elipsis: es un mensaje, no un nombre, y
 * cortado no se entiende. `maxWidthChars={1}` acota su ancho NATURAL para que una
 * frase larga no ensanche el panel (ver `README.md`); no la recorta. */
export default function AvisoListaQs({ label, ...propiedades }: { label: any; [p: string]: any }) {
  return (
    <label
      {...propiedades}
      cssClasses={["qs-aviso-lista"]}
      label={label}
      wrap
      wrapMode={Pango.WrapMode.WORD_CHAR}
      maxWidthChars={1}
      hexpand
      halign={Gtk.Align.FILL}
      xalign={0.5}
      justify={Gtk.Justification.CENTER}
    />
  )
}
