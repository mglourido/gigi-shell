// modulos/notificaciones/cleanup/cleanupEngine.ts
// Orchestrates cleanup: a one-time deep clean on real boot, and a dynamic sweep of
// expired/old notifications.
//
// Instead of polling every 60s, we keep a single one-shot timer aimed at the next
// moment a notification could become removable (its `timed` expiry, or its 7-day
// boundary). When that fires we sweep and re-arm for the following boundary. With no
// notifications there is no timer at all, so an idle shell has zero cleanup wakeups.
// Any change to the notification list re-arms the timer. In power-save (when the user
// opted to suspend notification filters) the timer is dropped; on resume we run an
// immediate catch-up sweep and re-arm.
import GLib from "gi://GLib"
import { notifications, replaceNotifications } from "../store.ts"
import { isNewBoot } from "./bootDetect.ts"
import { keepAfterBoot, keepUnexpired, keepWithin7Days } from "./partitions.ts"
import { nextWakeAt } from "./schedule.ts"
import { notifProcessingSuspended } from "../../../servicios/energia/powerState.ts"

// Un día: tras él el barrido simplemente recalcula y se vuelve a armar.
const MAX_DELAY_MS = 24 * 60 * 60 * 1000
let started = false
let sweepTimer: number | null = null
let sweeping = false

// Instante (epoch ms) al que apunta `sweepTimer`. Casi todo cambio del almacén (una notificación
// nueva, «marcar como leída») deja la próxima limpieza donde estaba —la marca la notificación más
// antigua, a 7 días—, y rearmar igualmente era un `source_remove` + `timeout_add` por cambio.
let wakeArmado: number | null = null

function stopTimer(): void {
  if (sweepTimer !== null) { GLib.source_remove(sweepTimer); sweepTimer = null }
  wakeArmado = null
}

/** Remove everything that has expired or aged out right now. */
function runSweep(): void {
  sweeping = true
  try {
    const now = Date.now()
    const all = notifications.get()
    const kept = all.filter(n => keepUnexpired(n, now) && keepWithin7Days(n, now))
    if (kept.length !== all.length) replaceNotifications(kept)
  } catch (e) {
    console.error("[notif] barrido de limpieza falló:", e)
  } finally {
    // Sin `finally`, una excepción dejaba `sweeping` en true y `scheduleNext` no volvía a
    // armar el temporizador en toda la sesión.
    sweeping = false
  }
  scheduleNext()
}

/** Arm a single one-shot timer at the next removal boundary, or none if unneeded. */
function scheduleNext(): void {
  if (sweeping) return // runSweep re-arms once at the end; ignore its own mutations
  if (notifProcessingSuspended.get()) { stopTimer(); return }
  const now = Date.now()
  const wake = nextWakeAt(notifications.get(), now)
  // El que ya está armado vence en el mismo instante (o antes, si lo acotó MAX_DELAY_MS, y
  // entonces el barrido recalcula y rearma): no hay nada que cambiar. Un `wake` ya vencido
  // (`nextWakeAt` lo sube a `now`) nunca coincide, así que ese caso sigue barriendo en el acto.
  if (sweepTimer !== null && wake !== null && wake === wakeArmado) return
  stopTimer()
  if (wake === null) return
  // Acotado: un `expiresAt` absurdo daba NaN o un retardo fuera del rango de `guint` de GLib.
  const delay = Number.isFinite(wake - now) ? Math.min(Math.max(0, wake - now), MAX_DELAY_MS) : MAX_DELAY_MS
  wakeArmado = wake
  sweepTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
    sweepTimer = null
    wakeArmado = null
    runSweep()
    return GLib.SOURCE_REMOVE
  })
}

/** Call once at startup (e.g. from app.ts main or a store import). Idempotent. */
export function startCleanupEngine(): void {
  if (started) return
  started = true

  // Deep clean once per real boot.
  if (isNewBoot()) {
    const now = Date.now()
    const kept = notifications.get().filter(n => keepAfterBoot(n, now))
    replaceNotifications(kept)
    console.log(`[notif] limpieza de arranque: se conservaron ${kept.length} notificaciones`)
  }

  // Immediate catch-up sweep, then arm the dynamic timer.
  runSweep()

  // Re-arm whenever the list changes (add/remove/replace all flow through this).
  notifications.subscribe(scheduleNext)

  // Suspend/resume with power-save. On resume, catch up immediately and re-arm.
  notifProcessingSuspended.subscribe(() => {
    if (notifProcessingSuspended.get()) stopTimer()
    else runSweep()
  })
}
