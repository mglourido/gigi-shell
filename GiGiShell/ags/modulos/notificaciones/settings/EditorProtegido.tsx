import { Gtk } from "ags/gtk4"
import type { NotifRule } from "../rules/types.ts"
import RuleEditor from "./RuleEditor.tsx"
import protegido from "../../ajustes/componentes/protegido.tsx"
import textos from "../../../textos/ajustes/notificaciones.json" with { type: "json" }

/** Aísla un editor de regla y permite volver a la lista si los datos viejos lo rompen. */
export default function EditorProtegido({
  nombre,
  rule,
  onClose,
}: {
  nombre: string
  rule: NotifRule
  onClose: () => void
}) {
  return protegido(`editor: ${nombre}`, () => <RuleEditor rule={rule} onClose={onClose} />, undefined,
    (aviso) => (
      <box orientation={Gtk.Orientation.VERTICAL} spacing={8} hexpand>
        {aviso}
        <button cssClasses={["st-add-btn"]} halign={Gtk.Align.START} onClicked={onClose}>
          <label label={textos.editor.acciones.revertir} />
        </button>
      </box>
    ))
}
