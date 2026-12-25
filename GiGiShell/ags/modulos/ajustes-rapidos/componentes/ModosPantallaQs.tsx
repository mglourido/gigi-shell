import { Gtk } from "ags/gtk4"
import { createComputed, For } from "ags"
import { alternarModo, idModoActivo, modosPantalla } from "../../../servicios/pantalla/service"
import type { ModoPantalla } from "../../../servicios/pantalla/modos"

const POR_FILA = 3

function BotonModo({ modo }: { modo: ModoPantalla }) {
  return (
    <button
      cssClasses={idModoActivo((id) =>
        id === modo.id ? ["qs-display-monitor-pill", "active"] : ["qs-display-monitor-pill"])}
      onClicked={() => alternarModo(modo.id)}
    >
      <label label={modo.nombre} ellipsize={3} maxWidthChars={1} hexpand />
    </button>
  )
}

/** Modos de luz nocturna y brillo: pulsar uno lo activa (y suspende el horario); pulsar el
 *  activo lo quita. Se crean en Ajustes > Pantalla; sin ninguno, el bloque no se ve. */
export default function ModosPantallaQs() {
  const filas = createComputed(() => {
    const modos = modosPantalla()
    const salida: (ModoPantalla | null)[][] = []
    for (let i = 0; i < modos.length; i += POR_FILA) {
      const fila: (ModoPantalla | null)[] = modos.slice(i, i + POR_FILA)
      while (fila.length < POR_FILA) fila.push(null)   // hueco: mantiene el ancho de columna
      salida.push(fila)
    }
    return salida
  })

  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={5} visible={filas((f) => f.length > 0)}>
      <box spacing={7}>
        <label cssClasses={["qs-section-icon"]} label="󰔎" />
        <label cssClasses={["qs-section-label"]} label="Modos" hexpand halign={Gtk.Align.START} />
      </box>
      <box orientation={Gtk.Orientation.VERTICAL} spacing={5}>
        <For each={filas}>
          {(fila: (ModoPantalla | null)[]) => (
            <box spacing={5} homogeneous>
              {fila.map((modo) => modo ? <BotonModo modo={modo} /> : <box />)}
            </box>
          )}
        </For>
      </box>
    </box>
  )
}
