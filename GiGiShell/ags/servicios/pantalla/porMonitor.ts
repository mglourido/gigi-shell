// Las ventanas del shell que existen una vez por pantalla, al día con las pantallas que hay. Sin
// esto, un monitor conectado después de arrancar se quedaba sin barra, y al desconectar uno sus
// ventanas reaparecían encima de las del que quedaba: dos barras apiladas, el doble de hueco.

import { createRoot } from "ags"

export interface MonitorSeguido {
  get_geometry(): { width: number }
  connect(senal: "notify::geometry", fn: () => void): number
}

export interface SalidasPorMonitor<M> {
  /** Los monitores que deben tener ventanas ahora. */
  monitores: () => M[]
  /** Todas las ventanas de la aplicación: así se sabe cuáles creó cada montaje. */
  ventanas: () => { destroy(): void }[]
}

/**
 * Llama a `montar` una vez por monitor, cada uno en su ámbito, y al irse el monitor desecha ese
 * ámbito (corren sus `onCleanup`) y destruye sus ventanas. Devuelve la función que hay que llamar
 * cada vez que cambie la lista.
 */
export function seguirMonitores<M extends MonitorSeguido>(salidas: SalidasPorMonitor<M>, montar: (monitor: M) => void): () => void {
  const montados = new Map<M, () => void>()
  const esperados = new WeakSet<M>()

  const sincronizar = () => {
    const actuales = salidas.monitores()
    for (const [monitor, desmontar] of montados) {
      if (actuales.includes(monitor)) continue
      montados.delete(monitor)
      try { desmontar() } catch (e) { console.error("[monitores] no se pudo desmontar:", e) }
    }
    for (const monitor of actuales) {
      if (montados.has(monitor)) continue
      // GDK anuncia un monitor recién conectado antes de saber cuál es ni cuánto mide: construir
      // entonces dejaba su barra enseñando los escritorios de otro.
      if (!monitor.get_geometry().width) {
        if (!esperados.has(monitor)) {
          esperados.add(monitor)
          monitor.connect("notify::geometry", sincronizar)
        }
        continue
      }
      const previas = new Set(salidas.ventanas())
      createRoot((desechar) => {
        try { montar(monitor) } catch (e) { console.error("[monitores] no se pudo montar:", e) }
        const propias = salidas.ventanas().filter((ventana) => !previas.has(ventana))
        montados.set(monitor, () => {
          // Primero los `onCleanup`: algunos todavía tocan sus widgets.
          try { desechar() } finally { for (const ventana of propias) ventana.destroy() }
        })
      })
    }
  }

  sincronizar()
  return sincronizar
}
