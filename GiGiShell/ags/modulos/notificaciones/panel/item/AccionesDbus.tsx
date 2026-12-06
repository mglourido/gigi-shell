import type { Accessor } from "ags"
import { Gtk } from "ags/gtk4"
import { invocarAccionViva } from "./acciones"
import { obtenerAccionesVisibles } from "../../popup/logica"
import { markRead, type StoredNotification } from "../../store"

/** Acciones explícitas de la notificación, limitadas a tres botones. */
export default function AccionesDbusItemNotificacion({
  notificacion,
  css = "",
}: { notificacion: StoredNotification, css?: Accessor<string> | string }) {
  const accionesVisibles = obtenerAccionesVisibles(notificacion)
  if (accionesVisibles.length === 0) return null

  return (
    <box cssClasses={["notif-dbus-actions"]} orientation={Gtk.Orientation.VERTICAL} css={css}>
      <Gtk.Separator cssClasses={["notif-dbus-linea"]} />
      <box cssClasses={["notif-dbus-fila"]} spacing={6}>
        {accionesVisibles.slice(0, 3).map((accion) => (
          <button
            cssClasses={["notif-dbus-btn"]}
            onClicked={() => {
              invocarAccionViva(notificacion.id, accion.id)
              markRead(notificacion.id)
            }}
          >
            <label label={accion.label} />
          </button>
        ))}
      </box>
    </box>
  )
}
