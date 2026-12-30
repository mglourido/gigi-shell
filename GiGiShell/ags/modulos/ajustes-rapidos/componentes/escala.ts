import { Gtk } from "ags/gtk4"
import GLib from "gi://GLib"
import { PASO_VOLUMEN } from "../../../servicios/multimedia/volumenAmplificado"
import { conectarCambioDeslizador } from "../../../utilidades/deslizador"

export function clamp(v: number, lo = 0, hi = 1) { return Math.max(lo, Math.min(hi, v)) }

/** Crea una escala horizontal sincronizada con un valor reactivo. */
export function makeScale(
  classes: string[],
  getValue: () => number,
  setValue: (v: number) => void,
  subscribe?: (cb: () => void) => void,
  layout: {
    hexpand?: boolean; heightRequest?: number; widthRequest?: number; max?: number
    /** Redondeo/imantado del valor antes de escribirlo (ver `volumenAmplificado.ts`).
     * Los deslizadores de volumen pasan `ajustarVolumen`; el resto no ajusta nada. */
    ajustar?: (v: number) => number
    /** Pinta el deslizador de naranja mientras el valor pasa del 100 %
     * (amplificación por software). Solo para los de volumen. */
    marcarAmplificado?: boolean
  } = {},
): Gtk.Scale {
  const max = layout.max ?? 1
  const ajustar = layout.ajustar ?? ((v: number) => v)
  const adj = new Gtk.Adjustment({
    lower: 0, upper: max,
    stepIncrement: PASO_VOLUMEN, pageIncrement: PASO_VOLUMEN * 5,
  })
  adj.value = clamp(getValue(), 0, max)
  // La clase se recalcula desde el VALOR, no desde quién lo cambió: así también
  // se pinta cuando el volumen lo sube otra herramienta (pavucontrol, `wpctl`).
  const marcarAmplificado = (v: number) => {
    if (!layout.marcarAmplificado) return
    const debe = v > 1
    // Se añade/quita SOLO esta clase: reasignar `cssClasses` borraría las que otros ponen
    // después (`silenciado`, que la fila de aparato conmuta desde el mute del endpoint).
    if (scale.cssClasses.includes("amplificado") === debe) return
    if (debe) scale.add_css_class("amplificado")
    else scale.remove_css_class("amplificado")
  }
  const scale = new Gtk.Scale({
    orientation: Gtk.Orientation.HORIZONTAL,
    adjustment: adj,
    drawValue: false,
    hexpand: layout.hexpand ?? true,
    valign: Gtk.Align.CENTER,
  })
  if (layout.heightRequest !== undefined) scale.heightRequest = layout.heightRequest
  if (layout.widthRequest !== undefined) scale.widthRequest = layout.widthRequest
  scale.cssClasses = classes
  marcarAmplificado(adj.value)
  // Se suscribe DESPUÉS de construir la escala: `marcarAmplificado` la toca.
  if (subscribe) {
    subscribe(() => {
      const v = clamp(getValue(), 0, max)
      adj.value = v
      marcarAmplificado(v)
    })
  }

  // El imán tiene que VERSE, y no basta con escribir el valor imantado: el
  // manejador de `change-value` corre ANTES del predeterminado de GTK, que
  // después pone en el ajuste el valor crudo del ratón — o sea que el relleno se
  // quedaría en el 98,3 % mientras por debajo se escribe el 100 %. Se corrige en
  // un `idle`, ya con GTK fuera; mientras arrastras lo pisa el siguiente evento
  // de movimiento (el tirador sigue al ratón, como debe) y al parar, encaja.
  let correccionPendiente = false
  conectarCambioDeslizador(scale, (val) => {
    const v = ajustar(clamp(val, 0, max))
    setValue(v)
    marcarAmplificado(v)
    if (v === val || correccionPendiente) return
    correccionPendiente = true
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      correccionPendiente = false
      adj.value = clamp(ajustar(adj.value), 0, max)
      return GLib.SOURCE_REMOVE
    })
  })
  return scale
}
