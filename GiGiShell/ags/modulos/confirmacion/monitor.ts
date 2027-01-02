// Monitor donde sale una tarjeta de `modulos/confirmacion/`: el enfocado en Hyprland, que es donde
// está mirando quien acaba de pedir la acción. Lo comparten la confirmación y la petición de nombre.

import app from "ags/gtk4/app"
import type { Gdk } from "ags/gtk4"
import { nombreMonitorEnfocado } from "../../servicios/escritorios/monitor"

export function monitorEnfocado(): Gdk.Monitor | undefined {
  const monitores = app.get_monitors()
  try {
    const nombre = nombreMonitorEnfocado()
    const m = monitores.find((g) => g.get_connector() === nombre)
    if (m) return m
  } catch (_) {}
  return monitores[0]
}
