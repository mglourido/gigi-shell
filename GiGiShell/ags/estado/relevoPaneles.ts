// Relevo entre paneles de la barra (Quick Settings ⇄ notificaciones).
//
// Al intercambiar Quick Settings y notificaciones, el panel entrante prepara su
// superficie y contenido en el hilo principal. La salida espera a que termine esa
// preparación para evitar tirones. Un timeout permite continuar si no llega el
// aviso de finalización.
import GLib from "gi://GLib"

/** Techo de la espera. Algo por encima del techo de preparación de los paneles
 *  (120 ms): ellos arrancan solos a los 120 ms pase lo que pase. */
const ESPERA_MAXIMA_MS = 160

let preparando = 0
const enEspera = new Set<() => void>()

function liberarEspera(): void {
  const pendientes = [...enEspera]
  enEspera.clear()
  for (const continuar of pendientes) {
    try { continuar() } catch (error) { console.error("[relevo] salida diferida:", error) }
  }
}

/**
 * Marca que un panel empieza a prepararse para entrar. Devuelve la función que
 * lo da por listo; es idempotente y hay que llamarla en TODAS las salidas de la
 * preparación (arranque de la entrada, cierre a medias, desmontaje).
 */
export function iniciarPreparacion(): () => void {
  preparando++
  let terminada = false
  return () => {
    if (terminada) return
    terminada = true
    preparando = Math.max(0, preparando - 1)
    if (preparando === 0) liberarEspera()
  }
}

/**
 * Ejecuta `continuar` (el arranque de una animación de salida) cuando ningún panel
 * se esté preparando. La comprobación va en un idle de prioridad alta —antes del
 * siguiente fotograma— y no en el acto: así da igual en qué orden cierre y abra
 * quien provoca el cambio (`alternarPanelNotificaciones` cierra antes de abrir;
 * `openQuickSettings`, al revés). Devuelve la cancelación, para cuando el panel se
 * vuelve a abrir antes de haber empezado a salir.
 */
export function trasPreparacion(continuar: () => void): () => void {
  let activo = true
  let idle: number | null = null
  let techo: number | null = null

  const soltarFuentes = () => {
    if (idle !== null) { GLib.source_remove(idle); idle = null }
    if (techo !== null) { GLib.source_remove(techo); techo = null }
    enEspera.delete(ejecutar)
  }
  function ejecutar(): void {
    if (!activo) return
    activo = false
    soltarFuentes()
    continuar()
  }

  idle = GLib.idle_add(GLib.PRIORITY_HIGH_IDLE, () => {
    idle = null
    if (preparando === 0) {
      ejecutar()
    } else {
      enEspera.add(ejecutar)
      techo = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ESPERA_MAXIMA_MS, () => {
        techo = null
        ejecutar()
        return GLib.SOURCE_REMOVE
      })
    }
    return GLib.SOURCE_REMOVE
  })

  return () => {
    activo = false
    soltarFuentes()
  }
}
