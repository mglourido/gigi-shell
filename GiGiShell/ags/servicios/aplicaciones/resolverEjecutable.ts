import GLib from "gi://GLib"
import { ejecutar } from "../../utilidades/ejecutar"

/** Ruta real del ejecutable de una app (o de lo que se haya tecleado): el daemon
 *  identifica a los programas por `/proc/PID/exe`, que ya viene resuelta. */
export async function resolverEjecutable(comandoORuta: string): Promise<string | null> {
  const primero = comandoORuta.trim().split(/\s+/)[0] ?? ""
  const ruta = primero.startsWith("/") ? primero : GLib.find_program_in_path(primero)
  if (!ruta) return null
  try {
    return (await ejecutar(["realpath", "-e", ruta])).trim() || null
  } catch {
    return null
  }
}
