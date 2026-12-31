import { Gtk } from "ags/gtk4"

export default function FilaTextoEliminable({ texto, quitar, alQuitar, ruta = false }: {
  texto: string
  quitar: string
  alQuitar: () => void
  ruta?: boolean
}) {
  return (
    <box spacing={5} valign={Gtk.Align.CENTER} cssClasses={["sp-rule-row"]}>
      <label cssClasses={["sp-clase-nombre"]} label={texto} halign={Gtk.Align.START}
        ellipsize={ruta ? 2 : 3} tooltipText={ruta ? texto : undefined} />
      <box hexpand />
      <button cssClasses={["sp-rule-del"]} onClicked={alQuitar} valign={Gtk.Align.CENTER} tooltipText={quitar}>
        <label label="󰅖" />
      </button>
    </box>
  )
}
