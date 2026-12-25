import { Gtk } from "ags/gtk4"
import { For } from "ags"
import { alternarModo, idModoActivo, modosPantalla } from "../../../servicios/pantalla/service"
import type { ModoPantalla } from "../../../servicios/pantalla/modos"
import CajaFluidaQs from "./CajaFluidaQs"

function BotonModo({ modo }: { modo: ModoPantalla }) {
  return (
    <button
      cssClasses={idModoActivo((id) =>
        id === modo.id ? ["qs-tile", "qs-modo-tile", "active"] : ["qs-tile", "qs-modo-tile"])}
      onClicked={() => alternarModo(modo.id)}
    >
      <label cssClasses={["qs-tile-label"]} label={modo.nombre} ellipsize={3} />
    </button>
  )
}

/** Modos de luz nocturna y brillo: pulsar uno lo activa (y suspende el horario); pulsar el
 *  activo lo quita. Se crean en Ajustes > Pantalla; sin ninguno, el bloque no se ve. */
export default function ModosPantallaQs() {
  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={5} visible={modosPantalla((m) => m.length > 0)}>
      <box spacing={7}>
        <label cssClasses={["qs-section-icon"]} label="󰔎" />
        <label cssClasses={["qs-section-label"]} label="Modos" hexpand halign={Gtk.Align.START} />
      </box>
      <CajaFluidaQs>
        {/* Sin `id`: un modo editado es un objeto nuevo y su botón se rehace con el nombre nuevo. */}
        <For each={modosPantalla}>
          {(modo: ModoPantalla) => <BotonModo modo={modo} />}
        </For>
      </CajaFluidaQs>
    </box>
  )
}
