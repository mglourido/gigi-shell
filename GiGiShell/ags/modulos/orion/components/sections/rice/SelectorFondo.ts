// modulos/orion/components/sections/rice/SelectorFondo.ts
//
// Selector de la imagen que se añade a un tramo. Ocupa la sección entera en lugar
// del editor de grupo: metido dentro de la tarjeta del tramo, con su propio
// desplazamiento, en pantallas pequeñas solo asomaba una franja de las miniaturas.
// No lleva `ScrolledWindow` propio: se desplaza con el de la sección.

import { Gtk } from "ags/gtk4"
import { THUMB_W, THUMB_H } from "../../../services/wallpaperThumbs"
import { cabeceraVuelta, columna, etiqueta, miniatura, nombreDe } from "./comunes"

export function SelectorFondo(
  titulo: string,
  candidatas: string[],
  alElegir: (path: string) => void,
  alVolver: () => void,
): Gtk.Widget {
  const raiz = columna(0)
  raiz.append(cabeceraVuelta(titulo, alVolver))

  if (candidatas.length === 0) {
    raiz.append(etiqueta("No queda ningún fondo libre que añadir.", ["rice-help", "dim"]))
    return raiz
  }

  // Misma disposición que la rejilla principal de Temas.
  const rejilla = new Gtk.FlowBox({ cssClasses: ["rice-grid"] })
  rejilla.selection_mode = Gtk.SelectionMode.NONE
  rejilla.column_spacing = 8
  rejilla.row_spacing = 8
  rejilla.min_children_per_line = 3
  rejilla.max_children_per_line = 3
  rejilla.homogeneous = true

  for (const path of candidatas) {
    const b = new Gtk.Button({ cssClasses: ["rice-chip-img-btn"] })
    b.set_child(miniatura(path, THUMB_W, THUMB_H))
    b.set_tooltip_text(nombreDe(path))
    b.connect("clicked", () => alElegir(path))
    rejilla.append(b)
  }
  raiz.append(rejilla)
  return raiz
}
