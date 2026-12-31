// Observa el foco del escritorio activo de cada salida con las señales compartidas.
import type { Gdk } from "ags/gtk4"
import { resolverMonitorHyprland } from "../../../servicios/escritorios/monitor"
import { obtenerHyprland, suscribirDatosEscritorios } from "../../../servicios/escritorios/controlador"

export function debeMostrarMascotaEnMonitor(monitorGdk: Gdk.Monitor): boolean {
  const monitor = resolverMonitorHyprland(monitorGdk)
  const idEscritorio = monitor?.activeWorkspace?.id
  // Sin escritorio resoluble no hay nada que tapar tampoco: se deja salir.
  if (idEscritorio == null) return true

  // Basta con saber si el foco está en este escritorio, sin consultar todos los clientes.
  return obtenerHyprland().focusedClient?.workspace?.id !== idEscritorio
}

/** Avisa cuando cambia si debe mostrarse la mascota en esta salida. El callback
 * recibe el valor ya deduplicado y se ejecuta también al suscribirse. */
export function suscribirActividadMascota(
  monitorGdk: Gdk.Monitor,
  alCambiar: (mostrar: boolean) => void,
): () => void {
  let anterior: boolean | null = null
  return suscribirDatosEscritorios(() => {
    const actual = debeMostrarMascotaEnMonitor(monitorGdk)
    if (actual === anterior) return
    anterior = actual
    alCambiar(actual)
  })
}
