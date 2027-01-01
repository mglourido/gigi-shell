// El hint de archivo añade una acción local que sigue disponible tras reiniciar AGS.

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
