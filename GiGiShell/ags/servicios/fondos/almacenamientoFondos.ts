// E/S síncrona de los JSON que también leen scripts externos de fondos.
import GLib from "gi://GLib"

export function leerJsonFondo(ruta: string): any {
  try {
    const [ok, contenido] = GLib.file_get_contents(ruta)
    if (!ok) return {}
    return JSON.parse(new TextDecoder().decode(contenido))
  } catch { return {} }
}

/** Escritura inmediata: wallpaper.sh y el planificador pueden leer el cambio en el siguiente proceso. */
export function guardarJsonFondo(ruta: string, datos: unknown): void {
  try {
    const directorio = GLib.path_get_dirname(ruta)
    if (!GLib.file_test(directorio, GLib.FileTest.EXISTS)) GLib.mkdir_with_parents(directorio, 0o755)
    GLib.file_set_contents(ruta, JSON.stringify(datos, null, 2))
  } catch { /* un fallo de escritura no debe romper la UI */ }
}
