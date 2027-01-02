import { Gtk } from "ags/gtk4"
import { onCleanup } from "ags"
import GObject from "gi://GObject"
import Pango from "gi://Pango"
import { orionVisible } from "../../../state"

export type Suscribible = { subscribe: (fn: () => void) => () => void }
export const SIN_RECORTE = { ellipsize: Pango.EllipsizeMode.NONE }

export function etiqueta(texto: string, clases: string[], opciones: Partial<Gtk.Label.ConstructorProps> = {}): Gtk.Label {
  return new Gtk.Label({ label: texto, cssClasses: clases, xalign: 0, ellipsize: Pango.EllipsizeMode.END, ...opciones })
}

const CajaFija = GObject.registerClass(
  class CajaFija extends Gtk.Box {
    ancho = 0
    alto: () => number = () => 0
    vfunc_measure(orientacion: Gtk.Orientation, _paraTamano: number): [number, number, number, number] {
      const tamano = orientacion === Gtk.Orientation.HORIZONTAL ? this.ancho : this.alto()
      return [tamano, tamano, -1, -1]
    }
    vfunc_size_allocate(ancho: number, alto: number, linea: number) {
      for (let c = this.get_first_child(); c; c = c.get_next_sibling()) c.allocate(ancho, alto, linea, null)
    }
  },
)

export function cajaFija(hijo: Gtk.Widget, ancho: number, alto: number | (() => number), recortar = true): Gtk.Box {
  const caja = new CajaFija()
  caja.set_layout_manager(null)
  caja.ancho = ancho
  caja.alto = typeof alto === "function" ? alto : () => alto
  caja.set_overflow(recortar ? Gtk.Overflow.HIDDEN : Gtk.Overflow.VISIBLE)
  caja.append(hijo)
  return caja
}

export function conReconstruccionPerezosa<W extends Gtk.Widget>(
  widget: W, reconstruir: () => void, fuentes: Suscribible[],
): W {
  let cargado = false
  const siCargado = () => { if (cargado && orionVisible.get()) reconstruir() }
  for (const fuente of fuentes) onCleanup(fuente.subscribe(siCargado))
  onCleanup(orionVisible.subscribe(() => { if (orionVisible.get()) siCargado() }))
  widget.connect("map", () => {
    if (cargado) return
    cargado = true
    reconstruir()
  })
  return widget
}
