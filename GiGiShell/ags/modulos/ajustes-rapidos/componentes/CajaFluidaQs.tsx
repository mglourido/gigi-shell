import { Gtk } from "ags/gtk4"
import Gdk from "gi://Gdk"
import GObject from "gi://GObject"

const HUECO_X = 3
const HUECO_Y = 1

const Caja = GObject.registerClass(
  class CajaFluidaQs extends Gtk.Box {
    vfunc_get_request_mode() {
      return Gtk.SizeRequestMode.HEIGHT_FOR_WIDTH
    }

    /** Reparte los hijos en filas para `ancho` y devuelve el alto; con `colocar`, los sitúa. */
    repartir(ancho: number, colocar: boolean): number {
      let x = 0, y = 0, altoFila = 0
      for (let hijo = this.get_first_child(); hijo; hijo = hijo.get_next_sibling()) {
        if (!hijo.should_layout()) continue
        const [minimo, natural] = hijo.measure(Gtk.Orientation.HORIZONTAL, -1)
        const w = Math.max(minimo, Math.min(natural, ancho))
        const h = hijo.measure(Gtk.Orientation.VERTICAL, w)[1]
        if (x > 0 && x + w > ancho) { x = 0; y += altoFila + HUECO_Y; altoFila = 0 }
        if (colocar) hijo.size_allocate(new Gdk.Rectangle({ x, y, width: w, height: h }), -1)
        x += w + HUECO_X
        altoFila = Math.max(altoFila, h)
      }
      return y + altoFila
    }

    vfunc_measure(orientacion: Gtk.Orientation, paraTamano: number): [number, number, number, number] {
      if (orientacion === Gtk.Orientation.VERTICAL) {
        const alto = this.repartir(paraTamano < 0 ? Number.MAX_SAFE_INTEGER : paraTamano, false)
        return [alto, alto, -1, -1]
      }
      // Pide solo lo que ocupa su hijo más ancho encogido: el ancho lo decide el panel.
      let minimo = 0
      for (let hijo = this.get_first_child(); hijo; hijo = hijo.get_next_sibling()) {
        minimo = Math.max(minimo, hijo.measure(orientacion, -1)[0])
      }
      return [minimo, minimo, -1, -1]
    }

    vfunc_size_allocate(ancho: number) {
      this.repartir(ancho, true)
    }
  },
)

/** Fila que salta de línea, con cada hijo a su ancho natural. `Gtk.FlowBox` no sirve: alinea
 *  en columnas y todos acaban tan anchos como el mayor. */
export default function CajaFluidaQs({ children }: { children: any }) {
  // Sin BoxLayout se usan las vfuncs de arriba (mismo patrón que `ContenedorAnchoQs`).
  return <Caja $={(self) => self.set_layout_manager(null)}>{children}</Caja>
}
