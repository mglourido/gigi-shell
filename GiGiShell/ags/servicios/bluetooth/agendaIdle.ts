import GLib from "gi://GLib"
import type { AgendaBluetooth } from "./listaDispositivos"

/** Une los refrescos repetidos en un solo turno del loop principal de GTK. */
export const agendaIdleBluetooth: AgendaBluetooth = {
  programar: (callback) => GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, callback),
  cancelar: (id) => GLib.source_remove(id),
}
