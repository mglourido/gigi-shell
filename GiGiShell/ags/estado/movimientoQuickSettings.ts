// Movimiento de Quick Settings, publicado por el propio panel para quien tenga
// que ir pegado a su borde inferior (la mascota, modulos/mascotas/Lagarto.tsx).
//
// `quickSettingsVisible` no basta: cambia al PEDIR la apertura o el cierre, y el
// panel no se mueve hasta terminar su preparación o el relevo con notificaciones
// (estado/relevoPaneles.ts). Aquí se anota el instante en que empieza a deslizarse.
import { createState } from "ags"

export interface MovimientoQuickSettings {
  tipo: "entrada" | "salida"
  /** Alto de la superficie del panel, en px lógicos. */
  alto: number
  /** Inicio del deslizamiento, en el reloj monótono (el de `get_frame_time`). */
  inicioUs: number
}

function crearControl() {
  const [movimiento, fijarMovimiento] = createState<MovimientoQuickSettings | null>(null)
  return { movimiento, fijarMovimiento }
}

const controlesPorMonitor = new WeakMap<object, ReturnType<typeof crearControl>>()

/** Estado exclusivo de una salida: hay una ventana de Quick Settings por monitor. */
export function obtenerMovimientoQuickSettings(monitor: object) {
  let control = controlesPorMonitor.get(monitor)
  if (!control) controlesPorMonitor.set(monitor, control = crearControl())
  return control
}
