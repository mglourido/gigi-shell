// Acción LOCAL «Abrir ubicación» para las notificaciones que señalan un archivo. Puro.
//
// Quien emite (capturas y grabaciones de `hypr/scripts/`) pone el hint
// `x-gigishell-archivo:<ruta absoluta>`; la ingesta guarda la ruta en `StoredNotification.archivo`
// y añade esta acción a `actions`, así que el popup y el panel la pintan como cualquier `-A`.
// Al pulsarla no se avisa al emisor por D-Bus: la resuelve el propio shell
// (`panel/item/acciones.ts`).
//
// POR QUÉ NO UN `notify-send -A … --wait` en el script: la acción D-Bus solo vive mientras el
// `notify-send` espera, y el shell no cierra lo que guarda en el panel. O el script se quedaba
// colgado hasta que el usuario descartara el aviso (uno por captura), o con un techo de espera
// (como `lib/firmas.sh`) el botón seguía en el historial sin hacer nada. Siendo local funciona
// siempre, también tras reiniciar AGS, y no deja procesos detrás.

export const HINT_ARCHIVO = "x-gigishell-archivo"
export const ACCION_MOSTRAR_UBICACION = "gigishell-mostrar-ubicacion"
const ETIQUETA_MOSTRAR_UBICACION = "Abrir ubicación"

type Acciones = { id: string; label: string }[]

/** La ruta del hint, solo si es absoluta: una relativa no diría a qué carpeta ir. */
export function rutaArchivoDeHint(valor: string | undefined): string | undefined {
  const ruta = valor?.trim()
  return ruta && ruta.startsWith("/") ? ruta : undefined
}

/** Las acciones del emisor más «Abrir ubicación» al final, si la notificación señala un archivo. */
export function accionesConUbicacion(acciones: Acciones, archivo: string | undefined): Acciones {
  if (!archivo || acciones.some((a) => a.id === ACCION_MOSTRAR_UBICACION)) return acciones
  return [...acciones, { id: ACCION_MOSTRAR_UBICACION, label: ETIQUETA_MOSTRAR_UBICACION }]
}
