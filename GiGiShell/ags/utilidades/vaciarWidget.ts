// Vaciar un árbol de widgets que ya no se usa. En GJS quitarlo de su padre, o destruir su ventana, no
// lo libera: un cierre conectado a algo que C retiene (un gesto, una función de dibujo, un hijo
// colgado) mantiene vivo todo lo que mira, y si mira a su propio widget el ciclo no se rompe nunca.
// No sale ningún error: solo crece la memoria.

import GObject from "gi://GObject"

export interface WidgetVaciable {
  get_first_child(): WidgetVaciable | null
  get_next_sibling(): WidgetVaciable | null
  get_child?(): WidgetVaciable | null
  set_child?(hijo: null): void
  remove?(hijo: WidgetVaciable): void
  remove_all?(): void
  remove_overlay?(hijo: WidgetVaciable): void
  set_start_widget?(hijo: null): void
  set_center_widget?(hijo: null): void
  set_end_widget?(hijo: null): void
  get_popover?(): WidgetVaciable | null
  set_popover?(popover: null): void
  set_menu_model?(modelo: null): void
  set_draw_func?(fn: null): void
  observe_controllers?(): { get_n_items(): number; get_item(i: number): object | null }
}

/** Un `PopoverMenu` tiene `set_child`, pero su contenido lo monta GTK a partir del modelo. */
const hijoUnico = (w: WidgetVaciable) =>
  w.set_child && !(w.set_menu_model && !w.get_popover) ? w.get_child!() : null

/**
 * Los hijos que se le pusieron desde fuera. Las tripas de un compuesto (deslizador, desplegable,
 * calendario, menú con modelo…), que no tiene API pública para ponerlos, ni se miran.
 */
function hijosPublicos(w: WidgetVaciable): WidgetVaciable[] {
  if (w.remove || w.remove_all || w.remove_overlay || w.set_start_widget) {
    const hijos: WidgetVaciable[] = []
    for (let h = w.get_first_child(); h; h = h.get_next_sibling()) hijos.push(h)
    return hijos
  }
  // El menú de un `MenuButton` no es su hijo, pero lo retiene igual.
  return [hijoUnico(w), w.get_popover?.() ?? null].filter((h) => h !== null)
}

function soltarHijos(w: WidgetVaciable): void {
  if (w.remove_all) w.remove_all()
  else if (w.remove) for (const h of hijosPublicos(w)) w.remove(h)
  else if (w.set_start_widget) {
    w.set_start_widget(null); w.set_center_widget!(null); w.set_end_widget!(null)
  } else {
    const principal = hijoUnico(w)
    if (w.remove_overlay) for (const h of hijosPublicos(w)) if (h !== principal) w.remove_overlay(h)
    if (principal) w.set_child!(null)
    if (w.get_popover?.()) w.set_popover!(null)
  }
}

/**
 * Suelta lo que se conectó a los gestos, teclas y demás controladores del widget: un cierre que mire
 * a su propio widget es un ciclo que sacarlo de su padre no rompe, porque el widget retiene al
 * controlador. No se quitan los controladores: GTK guarda punteros a los suyos.
 */
function desconectarControladores(w: WidgetVaciable): void {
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
 * Anota el árbol y devuelve cómo vaciarlo: desconecta sus controladores, suelta sus funciones de
 * dibujo y saca cada hijo de su padre. No se usa `run_dispose`: GTK vuelve a desechar al finalizar y
 * un `ListBox` o `FlowBox` con orden propio tumba el proceso.
 *
 * Se anota **antes** de desechar el ámbito: `<For>` y `<With>` descuelgan lo suyo al desecharse, y
 * lo descolgado conserva sus ciclos.
 */
export function anotarArbol(raiz: WidgetVaciable): () => void {
  const arbol: WidgetVaciable[] = [raiz]
  // El bucle recorre también lo que se va añadiendo.
  for (const w of arbol) arbol.push(...hijosPublicos(w))
  return () => {
    for (const w of arbol) {
      desconectarControladores(w)
      w.set_draw_func?.(null)
      soltarHijos(w)
    }
  }
}

/** Vacía ya un árbol que nadie va a volver a usar (lo que un `<For>` retira, una pieza descolgada). */
export const vaciarArbol = (raiz: WidgetVaciable): void => anotarArbol(raiz)()
