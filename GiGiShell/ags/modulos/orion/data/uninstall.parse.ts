// Lectura del desenlace de `hypr/scripts/desinstalar-app.sh desinstalar`.
// Puro: no importa GTK, GLib ni Gio, y por eso lo cubre `uninstall.parse.test.ts`
// con el runner de node.
//
// Es poca cosa, pero decide si se borra el favorito y si se tira la caché del
// catálogo, así que conviene que esa decisión esté probada y no enterrada en un
// `.then()` dentro de un widget.

/**
 * - `ok`        — hecho, la app ya no está.
 * - `externo`   — se ha delegado en otro programa (Steam) y **no vamos a saber**
 *                 si el usuario confirma. Ni se ha borrado nada todavía, ni la
 *                 pantalla vuelve a ser nuestra.
 * - `cancelado` — el usuario cerró el diálogo de contraseña.
 * - `error`     — no se pudo; el motivo va por notificación.
 */
export type ResultadoDesinstalacion = "ok" | "externo" | "cancelado" | "error"

const CONOCIDOS: readonly string[] = ["ok", "externo", "cancelado"]

/**
 * El script imprime una sola palabra por stdout y sale con 0 pase lo que pase
 * (ver el comentario de su bloque `desinstalar`). Aquí se lee la ÚLTIMA palabra
 * porque cualquier ruido previo —una traza de pacman, un aviso de un helper— no
 * debe cambiar el veredicto.
 *
 * Todo lo que no sea exactamente una de las palabras conocidas es `error`. Dar
 * por buena una salida que no entendemos significaría borrar el favorito de una
 * app que quizá sigue instalada.
 */
export function interpretarSalida(salida: string): ResultadoDesinstalacion {
  const palabra = salida.trim().split(/\s+/).pop() ?? ""
  return CONOCIDOS.includes(palabra) ? (palabra as ResultadoDesinstalacion) : "error"
}

/** Lo que la tarjeta de confirmación necesita de `desinstalar-app.sh detectar`. */
export interface Deteccion {
  /** `true` si ningún diálogo de contraseña va a hacer de confirmación. */
  confirmar: boolean
  /** Cómo está instalada («Flatpak», «Paquete del AUR»…); puede ir vacía. */
  etiqueta: string
  /** Advertencia que el script quiere que se lea antes de confirmar. */
  aviso: string
}

/**
 * Lee el JSON de `detectar`. Fail-safe: si la salida no se entiende, o
 * `confirmar` no es exactamente `false`, se pregunta — lo peor que cuesta es un
 * clic de más; lo contrario sería desinstalar sin preguntar a nadie.
 */
export function interpretarDeteccion(salida: string): Deteccion {
  try {
    const d = JSON.parse(salida)
    return {
      confirmar: d?.confirmar !== false,
      etiqueta: typeof d?.etiqueta === "string" ? d.etiqueta : "",
      aviso: typeof d?.aviso === "string" ? d.aviso : "",
    }
  } catch (_) {
    return { confirmar: true, etiqueta: "", aviso: "" }
  }
}
