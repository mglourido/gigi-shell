// utilidades/mostrarUbicacion.ts
//
// Abre la carpeta de un fichero y, si existe, lo selecciona. Dolphin ofrece
// `--select`; si no está instalado, se abre la carpeta con `xdg-open`. Las
// ventanas se anclan al escritorio actual mediante `lanzarAnclado`. Si el fichero
// ya no existe, abre la carpeta cuando aún está disponible.

import GLib from "gi://GLib"
import { execAsync } from "ags/process"
import { lanzarAnclado } from "./lanzarAnclado"
import { prioridadNormal } from "./prioridadNormal"

/** Comillas simples de shell: la ruta va dentro de la línea que ejecuta `lanzar-anclado.py`. */
const citar = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`

export function mostrarUbicacion(ruta: string): void {
  const carpeta = GLib.path_get_dirname(ruta)
  // `execAsync` lanza SÍNCRONO si el binario no existe (ver ags/CLAUDE.md): de ahí el `try`.
  try {
    if (GLib.file_test(ruta, GLib.FileTest.EXISTS) && GLib.find_program_in_path("dolphin")) {
      lanzarAnclado(`dolphin --select ${citar(ruta)}`)
    } else if (GLib.file_test(carpeta, GLib.FileTest.IS_DIR)) {
      execAsync(prioridadNormal(["xdg-open", carpeta])).catch(() => {})
    }
  } catch (e) {
    console.error("[mostrarUbicacion] no se pudo abrir el gestor de archivos:", e)
  }
}
