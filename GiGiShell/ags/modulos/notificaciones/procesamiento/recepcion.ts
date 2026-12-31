import { noMolestarActivo, observarEntrantes } from "../daemon/astal.ts"
import { alSerNuestroElNombre } from "../daemon/comprobacion.ts"
import { purgarCopiasHuerfanas } from "../daemon/copiaAstal.ts"
import { notificacionPermitida } from "../autoDnd/watcher.ts"
import type { StoredNotification } from "../estado/modelos.ts"
import { drenarPendientes } from "./drenado.ts"
import { ingest } from "./ingesta.ts"

let iniciada = false

/** La recepción dura toda la sesión, incluso si se desmontan todos los monitores. */
export function iniciarRecepcionNotificaciones(
  mostrar: (aviso: StoredNotification) => void,
  esPopupDuplicado: (aviso: StoredNotification) => boolean,
): void {
  if (iniciada) return
  observarEntrantes((entrante) => {
    const aviso = ingest(entrante, esPopupDuplicado)
    if (aviso && !noMolestarActivo() && notificacionPermitida(aviso)) mostrar(aviso)
  })
  iniciada = true
  // Con el nombre en otras manos Astal sería cliente del otro daemon.
  alSerNuestroElNombre(drenarPendientes)
  alSerNuestroElNombre(purgarCopiasHuerfanas)
}
