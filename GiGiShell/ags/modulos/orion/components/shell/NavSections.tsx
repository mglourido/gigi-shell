// Monta TODAS las secciones de una vez (no perezoso) y alterna su
// visibilidad, en vez de reconstruir al cambiar de pestaña: así una sección
// conserva su scroll y su estado interno (filtros, vista mosaico/lista…) al
// volver a ella.

import { createRoot, onCleanup } from "ags"
import { Gtk } from "ags/gtk4"
import { activeSection, onSectionChange, orionVisible } from "../../state"
import { SECTION_COMPONENTS } from "../sections"
import { ALTURA_FRANJA_SISTEMA, alturaFranjaInicio } from "../sections/HomeSection"
import type { NavegacionBusqueda } from "../shared/NavegacionBusqueda"

const ALTURA_VIEWPORT_ORION = 458
const ANCHO_VIEWPORT_ORION = 660

interface NavSectionsProps {
  navegacion: NavegacionBusqueda
}

export default function NavSections({ navegacion }: NavSectionsProps) {
  const widgets: Record<string, Gtk.Widget> = {}
  const componentes: Partial<Record<string, (navegacion: NavegacionBusqueda) => unknown>> = SECTION_COMPONENTS
  const fallidas = new Set<string>()
  const ambitos: Array<() => void> = []

  const outer = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["section-content"] })
  const scroll = new Gtk.ScrolledWindow({ cssClasses: ["orion-content-scroll"], vexpand: true })
  // EXTERNAL mantiene rueda/touchpad pero no crea una barra visible o pulsable.
  scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.EXTERNAL)
  // `height_request` y el `min-width` de CSS son mínimos: una subvista con
  // controles anchos o muchas filas podría aumentar su tamaño natural y hacer
  // crecer toda la layer de Orion. No propagar esa medida y fijar límites
  // iguales convierte este ScrolledWindow en el viewport estable del panel; el
  // contenido que sobre se desplaza dentro, no redimensiona el shell.
  scroll.set_propagate_natural_width(false)
  scroll.set_min_content_width(ANCHO_VIEWPORT_ORION)
  scroll.set_max_content_width(ANCHO_VIEWPORT_ORION)
  scroll.set_propagate_natural_height(false)
  scroll.set_child(outer)

  for (const [id, Component] of Object.entries(componentes)) {
    if (!Component) continue
    const w = construir(id, Component)
    w.visible = false
    widgets[id] = w
    outer.append(w)
  }

  function construir(id: string, Component: (navegacion: NavegacionBusqueda) => unknown): Gtk.Widget {
    let desechar: (() => void) | undefined
    try {
      const widget = createRoot((dispose) => {
        desechar = dispose
        return Component(navegacion) as Gtk.Widget
      })
      if (desechar) ambitos.push(desechar)
      fallidas.delete(id)
      return widget
    } catch (error) {
      try { desechar?.() } catch (limpieza) { console.error("[orion] error al limpiar sección:", limpieza) }
      console.error(`[orion] no se pudo abrir la sección ${id}:`, error)
      fallidas.add(id)
      return new Gtk.Box()
    }
  }

  function ajustarAltura(id: string) {
    // En Inicio el viewport cede lo que ocupan las dos franjas fijas de abajo;
    // la de arriba cambia de alto sola (aparece al sonar música o abrir un juego).
    const altura = id === "inicio"
      ? ALTURA_VIEWPORT_ORION - ALTURA_FRANJA_SISTEMA - alturaFranjaInicio.get()
      : ALTURA_VIEWPORT_ORION
    // Se limpia primero el mínimo porque al pasar de una sección alta a Inicio
    // GTK rechaza temporalmente un máximo menor que el mínimo anterior.
    scroll.set_min_content_height(-1)
    scroll.set_max_content_height(altura)
    scroll.set_min_content_height(altura)
    scroll.height_request = altura
  }

  function show(id: string) {
    const componente = componentes[id]
    if (fallidas.has(id) && componente) {
      const anterior = widgets[id]
      const previo = anterior.get_prev_sibling()
      const nuevo = construir(id, componente)
      outer.remove(anterior)
      outer.insert_child_after(nuevo, previo)
      widgets[id] = nuevo
    }
    for (const [wid, w] of Object.entries(widgets)) w.visible = wid === id
    ajustarAltura(id)
    scroll.get_vadjustment().set_value(0)
  }

  show(activeSection.get())
  onCleanup(onSectionChange(show))
  onCleanup(orionVisible.subscribe(() => {
    if (orionVisible.get() && fallidas.has(activeSection.get())) show(activeSection.get())
  }))
  // Sin resetear el desplazamiento: esto no es un cambio de sección.
  onCleanup(alturaFranjaInicio.subscribe(() => ajustarAltura(activeSection.get())))
  onCleanup(() => {
    for (const desechar of ambitos) {
      try { desechar() } catch (error) { console.error("[orion] error al cerrar sección:", error) }
    }
  })

  return scroll
}
