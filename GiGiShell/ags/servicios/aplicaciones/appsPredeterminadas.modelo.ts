import type Gio from "gi://Gio"

/** Formato compartido por las candidatas de tipos MIME y terminales. */
export interface AppCandidata {
  id: string
  nombre: string
  /** `Gio.Icon.to_string()`, igual que en Apps al inicio (ver `catalogoApps.ts`). */
  icono: string
}

export function aCandidata(app: Gio.AppInfo): AppCandidata {
  return {
    id: app.get_id() ?? "",
    nombre: app.get_display_name() || app.get_name() || app.get_id() || "",
    icono: app.get_icon()?.to_string() ?? "",
  }
}
