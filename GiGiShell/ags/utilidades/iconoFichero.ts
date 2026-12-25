import Gio from "gi://Gio"

/**
 * Icono del TIPO de fichero, el mismo que pinta Dolphin: se adivina el tipo
 * MIME por el nombre (sin leer el fichero, que podría estar en un disco lento)
 * y se pide su icono al sistema. Un `.AppImage` sale como `application/
 * vnd.appimage` y su icono genérico de ejecutable.
 */
export function iconoFichero(nombre: string): Gio.Icon | null {
  try {
    const [tipo] = Gio.content_type_guess(nombre, null)
    return tipo ? Gio.content_type_get_icon(tipo) : null
  } catch (_) {
    return null
  }
}
