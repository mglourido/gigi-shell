// Piezas compartidas por las tarjetas de la franja de Inicio (`franjaInicio.tsx`).

import { Gtk } from "ags/gtk4"
import Pango from "gi://Pango"
import { onCleanup } from "ags"
import GObject from "gi://GObject"
import { orionVisible } from "../../../state"
import { clientesJuego } from "../../../../../servicios/juegos/registro"
import { reproductoresMultimedia } from "../../../../../servicios/multimedia/mpris"

export const hayJuegos = () => clientesJuego.get().length > 0
const hayReproductor = () => reproductoresMultimedia.get().length > 0
export const hayPisoAhora = () => hayJuegos() || hayReproductor()

/**
 * Caja de tamaño FIJO (mínimo = natural = `ancho`×`alto`) alrededor de un hijo.
 *
 * Dos intentos fallidos antes de esta forma, los dos medidos:
 *   - Subclase de Gtk.Widget con `vfunc_dispose` en JS: las cartas y la portada
 *     se rehacen en cada reconstrucción, y al finalizarlas el GC tenía que
 *     ejecutar ese dispose en JS — GJS lo bloquea ("Attempting to run a JS
 *     callback during garbage collection") y el hijo quedaba sin desemparentar.
 *   - `Gtk.CustomLayout` con la medida en JS: GJS no sabe manejar los parámetros
 *     de salida de `GtkCustomMeasureFunc` y ABORTA el proceso (aserción de
 *     `CairoContext` en cwrapper.h, core dump con el marco dentro de
 *     `gtk_layout_manager_measure`). Tumbaba el shell entero al abrir Orion.
 * Una subclase de Gtk.Box SIN layout manager y sin dispose propio: la medida y la
 * asignación son vfuncs que solo corren durante el layout, y `GtkBox` desemparenta
 * sus hijos en su propio dispose, en C.
 */
const CajaFija = GObject.registerClass(
  class CajaFija extends Gtk.Box {
    ancho = 0
    alto: () => number = () => 0

    vfunc_measure(orientacion: Gtk.Orientation, _paraTamano: number): [number, number, number, number] {
      const t = orientacion === Gtk.Orientation.HORIZONTAL ? this.ancho : this.alto()
      return [t, t, -1, -1]
    }

    vfunc_size_allocate(ancho: number, alto: number, linea: number) {
      for (let c = this.get_first_child(); c; c = c.get_next_sibling()) c.allocate(ancho, alto, linea, null)
    }
  },
)

export function cajaFija(hijo: Gtk.Widget, ancho: number, alto: number | (() => number), recortar = true): Gtk.Box {
  const caja = new CajaFija()
  // Sin esto GtkBox mide con su BoxLayout y las vfuncs de arriba no se llaman.
  caja.set_layout_manager(null)
  caja.ancho = ancho
  caja.alto = typeof alto === "function" ? alto : () => alto
  caja.set_overflow(recortar ? Gtk.Overflow.HIDDEN : Gtk.Overflow.VISIBLE)
  caja.append(hijo)
  return caja
}

export function etiqueta(texto: string, clases: string[], opciones: Partial<Gtk.Label.ConstructorProps> = {}): Gtk.Label {
  // Recortable por defecto: una etiqueta sin elipsis tiene de mínimo su texto
  // entero y es justo lo que empujaba el ancho de la franja.
  const l = new Gtk.Label({
    label: texto, cssClasses: clases, xalign: 0, ellipsize: Pango.EllipsizeMode.END, ...opciones,
  })
  return l
}

// Para rótulos cortos y fijos: Pango mide sin el `letter-spacing` del CSS, así que
// con elipsis se recortaban ("TEMA ACTUA…") aun cabiendo de sobra.
export const SIN_RECORTE = { ellipsize: Pango.EllipsizeMode.NONE }

// ── Reconstrucción perezosa ───────────────────────────────────────────────────

export type Suscribible = { subscribe: (fn: () => void) => () => void }

/**
 * Reconstruye `widget` al mapearse por primera vez, y a partir de ahí ante cada
 * cambio de `fuentes` y en cada apertura de Orion. Antes del primer mapeo no
 * hace nada: la franja existe en todos los monitores desde el arranque.
 *
 * **Con Orion cerrado tampoco reconstruye**, aunque cambien las fuentes: cada
 * pista nueva, pausa o notificación rehacía las tarjetas en TODOS los monitores
 * (y "Sonando" decodificaba la carátula entera para sacar su color) sin que
 * nadie las viera. No hace falta apuntar que quedó pendiente: abrir Orion
 * reconstruye siempre, así que lo que cambió mientras tanto se pinta al abrir.
 */
export function conReconstruccionPerezosa<W extends Gtk.Widget>(
  widget: W, reconstruir: () => void, fuentes: Suscribible[],
): W {
  let cargado = false
  const siCargado = () => { if (cargado && orionVisible.get()) reconstruir() }
  for (const f of fuentes) onCleanup(f.subscribe(siCargado))
  onCleanup(orionVisible.subscribe(() => { if (orionVisible.get()) siCargado() }))
  widget.connect("map", () => {
    if (cargado) return
    cargado = true
    reconstruir()
  })
  return widget
}
