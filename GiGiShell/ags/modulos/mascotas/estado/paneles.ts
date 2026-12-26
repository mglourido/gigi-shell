// Geometría de los paneles de la barra que el lagarto debe esquivar (Quick
// Settings y Notificaciones, anclados al borde DERECHO; el calendario, al
// IZQUIERDO) y lógica pura de a dónde reubicarlo cuando uno se abre justo
// donde está.
//
// Los anchos están DUPLICADOS a propósito desde sus paneles reales (mismo
// patrón que ALTO_BARRA_MINIMO en Lagarto.tsx) en vez de importarlos: son
// `const` locales dentro de cada componente, no exports, y desenterrarlos
// añadiría acoplamiento a cambio de nada — si alguno cambia de ancho, este
// fichero debe actualizarse a mano:
//   - QuickSettings.tsx      → PANEL_TOTAL_WIDTH
//   - NotificationPanel.tsx  → PANEL_TOTAL_WIDTH
//   - PanelCalendario.tsx    → widthRequest
import type { MovimientoQuickSettings } from "../../../estado/movimientoQuickSettings"

export const ANCHO_QUICK_SETTINGS = 350
export const ANCHO_NOTIFICACIONES = 407
export const ANCHO_CALENDARIO = 428

// Deja al lagarto un pequeño respiro entre él y el borde del panel del que
// huye, para que no quede pegado a su sombra.
export const MARGEN_ESQUIVAR = 6

/** Curva `cubic-bezier(x1, y1, x2, y2)` de CSS. La `x` es monótona, así que se
 * despeja por bisección: 16 pasos dan un error muy por debajo de un píxel. */
function curvaBezier(x1: number, y1: number, x2: number, y2: number): (avance: number) => number {
  const eje = (a: number, b: number, t: number) =>
    3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t
  return (avance) => {
    if (avance <= 0) return 0
    if (avance >= 1) return 1
    let min = 0
    let max = 1
    for (let i = 0; i < 16; i++) {
      const medio = (min + max) / 2
      if (eje(x1, x2, medio) < avance) min = medio
      else max = medio
    }
    return eje(y1, y2, (min + max) / 2)
  }
}

// Deslizamiento de Quick Settings, DUPLICADO como los anchos de arriba:
//   - entrada: `qs-panel-slide-in` en estilos/_ajustes-rapidos.scss
//   - salida: `qs-panel-slide-out-dynamic` en QuickSettings.tsx, que recorre el
//     alto más PANEL_EXIT_CLEARANCE_RATIO
const ENTRADA_QS_MS = 280
const SALIDA_QS_MS = 220
const RECORRIDO_SALIDA_QS = 1.2
const curvaEntradaQs = curvaBezier(0.16, 1, 0.3, 1)
const curvaSalidaQs = curvaBezier(0.4, 0, 1, 1)

/**
 * Margen superior del lagarto en el instante `ahoraUs` para ir pegado al borde
 * inferior de Quick Settings. Depende solo del tiempo, no de pasos anteriores:
 * da igual si el lagarto aparece antes, durante o después del deslizamiento.
 * `desde` es el margen que tenía al empezar; `reposo`, el de debajo de la barra;
 * `inicioPanel`, dónde empieza el panel, que no coincide con el borde de la barra.
 */
export function margenConQuickSettings(
  movimiento: MovimientoQuickSettings | null,
  desde: number,
  reposo: number,
  inicioPanel: number,
  ahoraUs: number,
): { margen: number, terminado: boolean } {
  if (movimiento === null) return { margen: reposo, terminado: true }
  const ms = Math.max(0, (ahoraUs - movimiento.inicioUs) / 1000)
  if (movimiento.tipo === "entrada") {
    const destino = inicioPanel + movimiento.alto - 1
    const avance = curvaEntradaQs(ms / ENTRADA_QS_MS)
    return { margen: Math.round(desde + (destino - desde) * avance), terminado: ms >= ENTRADA_QS_MS }
  }
  if (ms >= SALIDA_QS_MS) return { margen: reposo, terminado: true }
  const subida = movimiento.alto * RECORRIDO_SALIDA_QS * curvaSalidaQs(ms / SALIDA_QS_MS)
  return { margen: Math.max(reposo, Math.round(desde - subida)), terminado: false }
}

export interface Empuje {
  x: number
  direccion: 1 | -1
}

/**
 * El lagarto (en `x`, ancho `anchoLagarto`) y un panel anclado al borde
 * DERECHO de una pantalla de `anchoTotal`, que ocupa `anchoPanel` px desde
 * ese borde. Si se solapan, devuelve dónde reubicarlo —justo a la izquierda
 * del panel, mirando hacia la izquierda, como si lo empujara al abrirse— y
 * el límite derecho que debe respetar mientras el panel siga abierto.
 * `null` si no hacía falta tocarlo.
 */
export function empujeDesdeDerecha(
  x: number,
  anchoLagarto: number,
  anchoTotal: number,
  anchoPanel: number,
): { empuje: Empuje | null, limiteDerecho: number } {
  const inicioPanel = anchoTotal - anchoPanel
  const limiteDerecho = Math.max(0, inicioPanel - MARGEN_ESQUIVAR - anchoLagarto)
  if (x + anchoLagarto <= inicioPanel) return { empuje: null, limiteDerecho }
  return { empuje: { x: limiteDerecho, direccion: -1 }, limiteDerecho }
}

/**
 * Mismo cálculo para un panel anclado al borde IZQUIERDO (el calendario):
 * empuja hacia la derecha, mirando hacia la derecha.
 */
export function empujeDesdeIzquierda(
  x: number,
  anchoTotal: number,
  anchoPanel: number,
): { empuje: Empuje | null, limiteIzquierdo: number } {
  const limiteIzquierdo = anchoPanel + MARGEN_ESQUIVAR
  if (x >= anchoPanel) return { empuje: null, limiteIzquierdo }
  return { empuje: { x: limiteIzquierdo, direccion: 1 }, limiteIzquierdo }
}

/**
 * Si al abrirse Quick Settings el lagarto se sube a él: solo cuando el panel le
 * tapa al menos medio cuerpo. Con menos, o lejos, sigue en la barra y como mucho
 * se aparta (`empujeDesdeDerecha`): así el salto es siempre el más corto.
 */
export function seSubeAQuickSettings(x: number, anchoLagarto: number, anchoTotal: number): boolean {
  return x + anchoLagarto / 2 >= anchoTotal - ANCHO_QUICK_SETTINGS
}

/**
 * Franja horizontal ([minX, maxX]) en la que puede pasearse el lagarto
 * mientras está "subido" a Quick Settings: el propio panel, con el mismo
 * margen de respiro a ambos lados.
 */
export function franjaQuickSettings(
  anchoLagarto: number,
  anchoTotal: number,
): { minX: number, maxX: number } {
  const inicioPanel = anchoTotal - ANCHO_QUICK_SETTINGS
  const minX = inicioPanel + MARGEN_ESQUIVAR
  const maxX = Math.max(minX, anchoTotal - anchoLagarto - MARGEN_ESQUIVAR)
  return { minX, maxX }
}
