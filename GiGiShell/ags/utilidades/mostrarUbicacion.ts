// utilidades/mostrarUbicacion.ts
//
// Abre el gestor de archivos en la carpeta de un fichero, con el fichero seleccionado. Lo usan
// «Mostrar ubicación» de Orion (ficha de app o fichero) y la acción «Abrir ubicación» de las
// notificaciones que señalan un archivo (capturas y grabaciones).
//
// Dolphin es el gestor del sistema y es el que sabe seleccionar (`--select`); va anclado al
// escritorio actual (`lanzarAnclado`). Sin él se abre la carpeta con lo que diga `xdg-open`. No se
// usa `org.freedesktop.FileManager1.ShowItems` por D-Bus: lo atiende un Dolphin arrancado por
// activación de D-Bus, con el entorno del bus y no el de la sesión, y no hace nada que
// `--select` no haga ya.
//
// Si el fichero ya no existe (movido o borrado después del aviso) se abre la carpeta, y si
// tampoco existe, nada: seleccionar algo que no está dejaría a Dolphin en una carpeta vacía.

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
