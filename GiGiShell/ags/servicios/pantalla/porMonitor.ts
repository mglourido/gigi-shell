// Las ventanas del shell que existen una vez por pantalla, al día con las pantallas que hay. Sin
// esto, un monitor conectado después de arrancar se quedaba sin barra, y al desconectar uno sus
// ventanas reaparecían encima de las del que quedaba: dos barras apiladas, el doble de hueco.

import { createRoot } from "ags"
import GObject from "gi://GObject"

export interface MonitorSeguido {
  get_geometry(): { width: number }
  connect(senal: "notify::geometry", fn: () => void): number
}

interface WidgetSeguido {
  get_first_child(): WidgetSeguido | null
  get_next_sibling(): WidgetSeguido | null
  get_child?(): WidgetSeguido | null
  set_child?(hijo: null): void
  remove?(hijo: WidgetSeguido): void
  remove_all?(): void
  remove_overlay?(hijo: WidgetSeguido): void
  set_start_widget?(hijo: null): void
  set_center_widget?(hijo: null): void
  set_end_widget?(hijo: null): void
  observe_controllers?(): { get_n_items(): number; get_item(i: number): object | null }
}

export interface VentanaSeguida extends WidgetSeguido {
  destroy(): void
}

export interface SalidasPorMonitor<M> {
  /** Los monitores que deben tener ventanas ahora. */
  monitores: () => M[]
  /** Todas las ventanas de la aplicación: así se sabe cuáles creó cada montaje. */
  ventanas: () => VentanaSeguida[]
}

/**
 * Los hijos que se le pusieron desde fuera. Las tripas de un compuesto (deslizador, desplegable,
 * calendario…), que no tiene API pública para ponerlos, ni se miran.
 */
function hijosPublicos(w: WidgetSeguido): WidgetSeguido[] {
  if (w.remove || w.remove_all || w.remove_overlay || w.set_start_widget) {
    const hijos: WidgetSeguido[] = []
    for (let h = w.get_first_child(); h; h = h.get_next_sibling()) hijos.push(h)
    return hijos
  }
  const unico = w.set_child ? w.get_child!() : null
  return unico ? [unico] : []
}

function soltarHijos(w: WidgetSeguido): void {
  if (w.remove_all) w.remove_all()
  else if (w.remove) for (const h of hijosPublicos(w)) w.remove(h)
  else if (w.set_start_widget) {
    w.set_start_widget(null); w.set_center_widget!(null); w.set_end_widget!(null)
  } else {
    const principal = w.set_child ? w.get_child!() : null
    if (w.remove_overlay) for (const h of hijosPublicos(w)) if (h !== principal) w.remove_overlay(h)
    if (principal) w.set_child!(null)
  }
}

/**
 * Suelta lo que se conectó a los gestos, teclas y demás controladores del widget: un cierre que mire
 * a su propio widget es un ciclo que sacarlo de su padre no rompe, porque el widget retiene al
 * controlador. No se quitan los controladores: GTK guarda punteros a los suyos.
 */
function desconectarControladores(w: WidgetSeguido): void {
  const lista = w.observe_controllers?.()
  if (!lista) return
  for (let i = 0; i < lista.get_n_items(); i++) {
    const controlador = lista.get_item(i) as GObject.Object
    let tipo = (controlador.constructor as any).$gtype
    for (; tipo && tipo.name !== "GObject"; tipo = GObject.type_parent(tipo)) {
      for (const id of GObject.signal_list_ids(tipo)) {
        GObject.signal_handlers_disconnect_matched(controlador, { signalId: GObject.signal_name(id)! })
      }
    }
  }
}

/**
 * Anota el árbol de la ventana y devuelve cómo destruirla **y vaciarla**. Con `destroy()` solo, GJS
 * no libera nada si el cierre de un widget mira a un antepasado (lo normal: el botón que oculta su
 * panel): el hijo, que sigue colgado, lo retiene, y el árbol entero se queda en cada conexión de
 * monitor mientras viva el shell. Sacando cada hijo de su padre el ciclo se rompe. No se usa
 * `run_dispose`: GTK vuelve a desechar al finalizar y un `ListBox` o `FlowBox` con orden propio
 * tumba el proceso.
 *
 * Se anota **antes** de desechar el ámbito: `<For>` y `<With>` descuelgan lo suyo al desecharse, y
 * lo descolgado conserva sus ciclos.
 */
function anotarVentana(ventana: VentanaSeguida): () => void {
  const arbol: WidgetSeguido[] = [ventana]
  // El bucle recorre también lo que se va añadiendo.
  for (const w of arbol) arbol.push(...hijosPublicos(w))
  return () => {
    ventana.destroy()
    for (const w of arbol) {
      desconectarControladores(w)
      soltarHijos(w)
    }
  }
}

/**
 * Llama a `montar` una vez por monitor, cada uno en su ámbito, y al irse el monitor desecha ese
 * ámbito (corren sus `onCleanup`) y libera sus ventanas. Devuelve la función que hay que llamar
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
          const liberar = propias.map(anotarVentana)
          try { desechar() } finally { for (const fin of liberar) fin() }
        })
      })
    }
  }

  sincronizar()
  return sincronizar
}
