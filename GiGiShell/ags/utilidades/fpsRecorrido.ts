// Frecuencia de actualización ajustada a lo que se mueve: una barra de progreso que avanza menos
// de un píxel físico entre dos actualizaciones repinta para nada. Lo justo es UNA actualización
// por píxel que recorre, sin pasar de los Hz del monitor donde se ve (más no se puede mostrar).
// No pasa por `topeFps()`: no es un techo de ahorro, es la cadencia exacta que el movimiento pide
// (ver «Animaciones y límite de fps» en `ags/CLAUDE.md`).
import type { Gtk } from "ags/gtk4"

const HZ_POR_DEFECTO = 60

/** Hz del monitor donde está `widget` (60 si aún no tiene superficie). */
export function hzDeWidget(widget: Gtk.Widget): number {
  try {
    const superficie = widget.get_native()?.get_surface()
    const monitor = superficie ? superficie.get_display().get_monitor_at_surface(superficie) : null
    const mhz = monitor?.get_refresh_rate() ?? 0
    return mhz > 0 ? mhz / 1000 : HZ_POR_DEFECTO
  } catch {
    return HZ_POR_DEFECTO
  }
}

/**
 * Escala REAL de la superficie de `widget`. No `get_scale_factor()`: ese es entero y redondea hacia
 * arriba (1,25 → 2), así que con escala fraccionaria contaba un 60 % más de píxeles de los que hay.
 */
export function escalaDeWidget(widget: Gtk.Widget): number {
  try {
    const escala = widget.get_native()?.get_surface()?.get_scale() ?? 0
    return escala > 0 ? escala : widget.get_scale_factor()
  } catch {
    return 1
  }
}

/** Ancho de `widget` en píxeles FÍSICOS, 0 sin asignar. */
export function anchoFisico(widget: Gtk.Widget): number {
  return widget.get_width() * escalaDeWidget(widget)
}

/**
 * Intervalo en ms para que algo que se mueve a `pxPorSegundo` píxeles físicos (en su tramo más
 * rápido) avance ~1 px por actualización, acotado a los `hz` del monitor y a 1 actualización/s.
 */
export function intervaloPorPixel(pxPorSegundo: number, hz: number): number {
  const fps = Math.min(hz, Math.max(1, Math.ceil(pxPorSegundo)))
  return Math.max(1, Math.round(1000 / fps))
}
