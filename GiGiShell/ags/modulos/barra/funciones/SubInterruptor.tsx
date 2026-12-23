import { With, type Accessor } from "ags"
import { Gtk } from "ags/gtk4"

// Interruptor de una subopción de los desplegables del menú del logo Arch. El estado se
// enseña como un chip ON/OFF que se rellena con el acento al encenderse, igual que la
// fila de la función. Va FUERA del <button> de la fila (ver OpcionesMantenerDespierto).
export default function SubInterruptor({
  etiqueta,
  activo,
  alternar,
  tooltip,
  sensible,
}: {
  etiqueta: string
  activo: Accessor<boolean>
  alternar: () => void
  tooltip?: string | Accessor<string>
  sensible?: Accessor<boolean>
}) {
  return (
    <button
      cssClasses={["fn-menu-subbutton"]}
      focusable={false}
      sensitive={sensible ?? true}
      tooltipText={tooltip ?? ""}
      onClicked={alternar}
    >
      <box cssClasses={["fn-menu-subrow"]} spacing={6}>
        <label cssClasses={["fn-menu-sublabel"]} label={etiqueta} xalign={0} hexpand />
        <With value={activo}>
          {(encendido: boolean) => (
            <box cssClasses={encendido ? ["fn-menu-state", "on"] : ["fn-menu-state"]}>
              <label label={encendido ? "ON" : "OFF"} />
            </box>
          )}
        </With>
      </box>
    </button>
  )
}
