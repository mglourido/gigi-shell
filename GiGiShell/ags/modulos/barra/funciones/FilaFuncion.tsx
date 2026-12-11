import { With } from "ags"
import { Gtk } from "ags/gtk4"
import ChipEstadoFuncion from "./ChipEstadoFuncion"
import type { FuncionBarra } from "./registro"

/** Engancha `mientrasVisible` al mapeo de la fila: la ventana del menú se desmapea al
 *  cerrarse (y un widget destruido emite `unmap` antes), así que no queda demanda colgada. */
function seguirVisibilidad(fila: Gtk.Widget, funcion: FuncionBarra) {
  const pedir = funcion.mientrasVisible
  if (!pedir) return
  let soltar: (() => void) | null = null
  fila.connect("map", () => {
    soltar?.()
    soltar = pedir()
  })
  fila.connect("unmap", () => {
    soltar?.()
    soltar = null
  })
}

export default function FilaFuncion({ funcion }: { funcion: FuncionBarra }) {
  return (
    <box
      orientation={Gtk.Orientation.VERTICAL}
      $={(self: Gtk.Widget) => seguirVisibilidad(self, funcion)}
    >
      <box>
        <With value={funcion.habilitada}>
          {(activa: boolean) => (
            <button
              cssClasses={activa ? ["fn-menu-button", "active"] : ["fn-menu-button"]}
              focusable={false}
              hexpand
              onClicked={() => funcion.alternar(!funcion.habilitada.get())}
            >
              <box cssClasses={["fn-menu-row"]} spacing={6}>
                <label
                  cssClasses={["fn-menu-label"]}
                  label={funcion.etiqueta}
                  xalign={0}
                  hexpand
                />
                <box cssClasses={["fn-menu-state"]}>
                  <ChipEstadoFuncion funcion={funcion} activa={activa} />
                </box>
              </box>
            </button>
          )}
        </With>
      </box>
      {funcion.expandir ? (
        <box>
          <With value={funcion.habilitada}>
            {(activa: boolean) => activa && funcion.expandir!()}
          </With>
        </box>
      ) : null}
    </box>
  )
}
