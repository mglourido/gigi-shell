import { execAsync } from "ags/process"
import { prioridadNormal } from "../../utilidades/prioridadNormal"

/** Abre el monitor interactivo de procesos con la prioridad propia de los hijos del shell. */
export function abrirMonitorDeRecursos(): Promise<string> {
  try {
    return execAsync(prioridadNormal(["kitty", "--class", "floating_terminal", "-e", "btop"]))
  } catch (error) {
    // execAsync puede lanzar antes de devolver una promesa cuando no está instalado kitty.
    return Promise.reject(error)
  }
}
