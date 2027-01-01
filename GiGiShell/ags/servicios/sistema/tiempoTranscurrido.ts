import GLib from "gi://GLib"
import { leerSegundosDesdeArranque } from "./uptime.ts"

const monotonoMs = () => GLib.get_monotonic_time() / 1000
let desfaseInicial: number | null = null
let suspendidoMs = 0

/** Combina la precisión del reloj monotónico con el tiempo en suspensión de Linux. */
export function actualizarTiempoSuspendido() {
  const desdeArranque = leerSegundosDesdeArranque()
  if (desdeArranque === null) return
  const desfase = desdeArranque * 1000 - monotonoMs()
  desfaseInicial ??= desfase
  // /proc/uptime redondea a centésimas. La corrección solo puede aumentar.
  const correccion = desfase - desfaseInicial
  if (correccion - suspendidoMs >= 10) suspendidoMs = correccion
}

export const tiempoTranscurridoMs = () => monotonoMs() + suspendidoMs
