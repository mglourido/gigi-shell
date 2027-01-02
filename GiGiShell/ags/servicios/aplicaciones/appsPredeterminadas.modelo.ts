/** Formato compartido por las candidatas de tipos MIME y terminales. */
export interface AppCandidata {
  id: string
  nombre: string
  /** `Gio.Icon.to_string()`, igual que en Apps al inicio (ver `catalogoApps.ts`). */
  icono: string
}
