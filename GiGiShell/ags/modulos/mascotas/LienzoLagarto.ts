// Superficie donde se pinta la mascota: ocupa la ventana entera y dibuja un
// recorte de la hoja de sprites en la posición que se le diga.
//
// No es un Gtk.Picture que se mueve con márgenes por dos motivos. Moverlo
// recalculaba el layout en cada paso, y los gestos de ratón medían sobre un
// widget que se desplazaba bajo el puntero, así que el arrastre se peleaba
// consigo mismo. Además Gtk.Picture suaviza al escalar: aquí se pide NEAREST con
// celdas de un número entero de píxeles FÍSICOS (ver `ladoCelda`).
import { Gtk } from "ags/gtk4"
import type { Gdk } from "ags/gtk4"
import GObject from "gi://GObject"
import Graphene from "gi://Graphene"
import Gsk from "gi://Gsk"

const PX_LOGICOS_POR_CELDA = 1.6

/** Lado de una celda en px lógicos, entero en píxeles físicos a esta escala. */
export function ladoCelda(escala: number): number {
  return Math.max(1, Math.round(PX_LOGICOS_POR_CELDA * escala)) / escala
}

export interface Dibujo {
  hoja: Gdk.Texture
  /** Tamaño del fotograma, en celdas. */
  ancho: number
  alto: number
  fila: number
  columna: number
  celda: number
  /** Dónde cae en la ventana el eje de volteo del cuerpo, en px lógicos. */
  centroX: number
  /** Ese mismo eje dentro del fotograma, en celdas. */
  eje: number
  direccion: 1 | -1
}

export const LienzoLagarto = GObject.registerClass(
  class LienzoLagarto extends Gtk.Widget {
    dibujo: Dibujo | null = null

    vfunc_snapshot(snapshot: Gtk.Snapshot) {
      const d = this.dibujo
      if (!d) return
      const ancho = d.ancho * d.celda
      const alto = d.alto * d.celda
      const izquierda = -d.eje * d.celda
      snapshot.save()
      snapshot.translate(new Graphene.Point({ x: d.centroX, y: 0 }))
      snapshot.scale(d.direccion, 1)
      snapshot.push_clip(new Graphene.Rect().init(izquierda, 0, ancho, alto))
      snapshot.append_scaled_texture(d.hoja, Gsk.ScalingFilter.NEAREST, new Graphene.Rect().init(
        izquierda - d.columna * ancho, -d.fila * alto,
        d.hoja.get_width() * d.celda, d.hoja.get_height() * d.celda,
      ))
      snapshot.pop()
      snapshot.restore()
    }
  },
)
