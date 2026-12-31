import { invocarAccionAstal } from "../../daemon/astal.ts"
import type { StoredNotification } from "../../store"
import { ACCION_MOSTRAR_UBICACION } from "../../procesamiento/ubicacionArchivo"
import { mostrarUbicacion } from "../../../../utilidades/mostrarUbicacion"

/** Invoca una acción de la notificación. Las locales (`procesamiento/ubicacionArchivo.ts`) las
 *  resuelve el shell; el resto se envía al emisor si la notificación sigue viva en el daemon. */
export function invocarAccion(notificacion: StoredNotification, idAccion: string): void {
  if (idAccion === ACCION_MOSTRAR_UBICACION) {
    if (notificacion.archivo) mostrarUbicacion(notificacion.archivo)
    return
  }
  invocarAccionAstal(notificacion.id, idAccion)
}
