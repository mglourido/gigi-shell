// La copia de AstalNotifd de cada notificación vive SOLO mientras la notificación esté en el
// almacén del shell (`notifications.json`).
//
// AstalNotifd guarda su propia lista y la persiste en dconf (`io.astal.notifd notifications`),
// reescribiendo la lista ENTERA con cada notificación que llega o se cierra. El shell tiene su propio
// almacén y nunca cerraba esa copia, así que crecía sin tope: medido, 173 notificaciones (~55 KB)
// en Astal frente a 8 en el panel, y cada `Notify` reescribía la base dconf completa (61 KB) y
// difundía esos 55 KB a quien vigilara la clave. Además retenía en gjs un `AstalNotifd.Notification`
// por cada una.
//
// La copia solo hace falta para lo que necesita la notificación viva en el daemon: invocar una
// acción o responder (`get_notification(id)?.invoke`). Eso solo se puede hacer desde una tarjeta
// del panel o desde un popup, y las dos existen únicamente mientras la notificación está en el
// almacén. Fuera de él, la copia es basura.
//
// Cerrarla envía `NotificationClosed` (motivo «descartada») a la app que la mandó: es lo que dice el
// estándar para una notificación que el usuario quita, y lo que hacen dunst y mako.
import AstalNotifd from "gi://AstalNotifd"
import GLib from "gi://GLib"
import { notifications } from "../store.ts"

/** Cierra en el daemon la copia de `id`, si todavía existe. Las diferidas (ids ≥ 3.000.000.000)
 *  nunca estuvieron en Astal: `get_notification` da null y no se hace nada. */
function cerrarCopiaAstal(id: number): void {
  try {
    AstalNotifd.get_default().get_notification(id)?.dismiss()
  } catch (e) {
    console.error(`[notif] no se pudo cerrar la copia de Astal de ${id}:`, e)
  }
}

/** Cierra la copia de `id` cuando vuelva el bucle principal, nunca en el acto: casi todo cierre
 *  ocurre dentro de una señal `notified` (lo suprimido, lo silenciado, y lo que la deduplicación o
 *  el tope sacan al entrar otra), a veces de la MISMA notificación, y cerrarla ahí la quitaría del
 *  daemon a mitad de la emisión, antes de que Astal termine con ella. */
export function cerrarCopiaAstalAlTerminar(id: number): void {
  GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
    cerrarCopiaAstal(id)
    return GLib.SOURCE_REMOVE
  })
}

/** Cierra todas las copias que el almacén ya no tiene. Es la purga de lo acumulado en sesiones
 *  anteriores, cuando nada las cerraba; a partir de ahí la mantiene al día `ingesta.ts`. Solo debe
 *  correr con el nombre D-Bus en nuestras manos: si no, Astal es cliente de otro daemon. */
export function purgarCopiasHuerfanas(): void {
  try {
    const activos = new Set(notifications.get().map(({ id }) => id))
    let cerradas = 0
    for (const copia of AstalNotifd.get_default().get_notifications()) {
      if (activos.has(copia.id)) continue
      copia.dismiss()
      cerradas++
    }
    if (cerradas > 0) console.log(`[notif] cerradas ${cerradas} copias huérfanas de AstalNotifd`)
  } catch (e) {
    console.error("[notif] la purga de copias de Astal falló:", e)
  }
}
