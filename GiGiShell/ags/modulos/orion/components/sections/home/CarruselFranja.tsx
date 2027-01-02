import { Gtk, Gdk } from "ags/gtk4"
import { onCleanup } from "ags"
import GLib from "gi://GLib"
import { orionVisible } from "../../../state"
import { etiqueta, SIN_RECORTE, type Suscribible } from "./utilidadesFranja"

// ── Carrusel ──────────────────────────────────────────────────────────────────
// Cada página declara su título, una acción de cabecera opcional y, si solo tiene
// sentido a ratos, `hayContenido`. Las páginas sin contenido NO se enseñan (ni
// punto ni hueco): un carrusel que se detiene en una página vacía es ruido.
//
// El ORDEN es la prioridad: al abrir Orion se va a la primera página con
// contenido. Por eso "Jugando ahora" va delante — con un juego abierto es lo que
// manda; sin juegos desaparece y queda "Reciente" como única página, sin puntos.

export interface PaginaCarrusel {
  id: string
  titulo: string
  widget: Gtk.Widget
  accion?: { icono: string; tooltip: string; alPulsar: () => void }
  hayContenido?: { get: () => boolean } & Suscribible
  /**
   * Si puede ser la página de ENTRADA (por defecto, sí). Distinto de tener
   * contenido: un reproductor en pausa se sigue enseñando, pero no merece
   * recibirte al abrir Orion — y ocultarlo al pausar lo haría desaparecer justo
   * mientras lo miras.
   */
  prioritaria?: { get: () => boolean } & Suscribible
}

export default function Carrusel(paginas: PaginaCarrusel[]): Gtk.Widget {
  const raiz = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["fc-carrusel"], hexpand: true })

  const cabecera = new Gtk.Box({ cssClasses: ["fc-cabecera"], spacing: 6 })
  const titulo = etiqueta("", ["fi-eyebrow"], { hexpand: true, ...SIN_RECORTE })
  const puntos = new Gtk.Box({ cssClasses: ["fc-puntos"], spacing: 4, valign: Gtk.Align.CENTER })
  const accion = new Gtk.Button({ cssClasses: ["fc-accion"], valign: Gtk.Align.CENTER })
  const iconoAccion = new Gtk.Image({ pixelSize: 11 })
  accion.set_child(iconoAccion)
  cabecera.append(titulo)
  cabecera.append(accion)
  cabecera.append(puntos)
  raiz.append(cabecera)

  const pila = new Gtk.Stack({ vexpand: true })
  pila.set_transition_type(Gtk.StackTransitionType.SLIDE_LEFT_RIGHT)
  pila.set_transition_duration(180)
  for (const p of paginas) pila.add_named(p.widget, p.id)
  raiz.append(pila)

  const botonesPunto = paginas.map((p) => {
    const b = new Gtk.Button({ cssClasses: ["fc-punto"], tooltipText: p.titulo })
    b.connect("clicked", () => ir(p.id))
    puntos.append(b)
    return b
  })

  const visibles = () => paginas.filter(p => p.hayContenido?.get() ?? true)
  let actual: string | null = null
  let manejadorAccion: number | null = null

  function pintar() {
    const vis = visibles()
    paginas.forEach((p, i) => { botonesPunto[i].visible = vis.includes(p) })
    puntos.visible = vis.length > 1
  }

  function ir(id: string) {
    const p = paginas.find(x => x.id === id)
    if (!p) return
    actual = id
    pila.set_visible_child_name(id)
    titulo.label = p.titulo.toUpperCase()
    paginas.forEach((x, i) => {
      if (x.id === id) botonesPunto[i].add_css_class("activo")
      else botonesPunto[i].remove_css_class("activo")
    })
    if (manejadorAccion !== null) accion.disconnect(manejadorAccion)
    manejadorAccion = null
    accion.visible = !!p.accion
    if (p.accion) {
      iconoAccion.icon_name = p.accion.icono
      accion.set_tooltip_text(p.accion.tooltip)
      manejadorAccion = accion.connect("clicked", p.accion.alPulsar)
    }
    pintar()
  }

  const prioritarias = () => visibles().filter(p => p.prioritaria?.get() ?? true)

  /** Vuelve a la página de entrada: la primera con contenido que pueda serlo. */
  function irAPrimera() {
    const destino = prioritarias()[0] ?? visibles()[0] ?? paginas[paginas.length - 1]
    ir(destino.id)
  }

  function paso(delta: number) {
    const vis = visibles()
    if (vis.length < 2) return
    const i = Math.max(0, vis.findIndex(p => p.id === actual))
    ir(vis[(i + delta + vis.length) % vis.length].id)
  }

  const PAUSA_TOUCHPAD_US = 500_000
  let ultimoSentidoTouchpad = 0
  let instanteUltimoCambioTouchpad = 0
  let ejeTouchpad: "horizontal" | "vertical" | null = null
  const rueda = new Gtk.EventControllerScroll({
    flags: Gtk.EventControllerScrollFlags.BOTH_AXES | Gtk.EventControllerScrollFlags.DISCRETE,
  })
  rueda.connect("scroll-begin", () => {
    ultimoSentidoTouchpad = 0
    ejeTouchpad = null
  })
  rueda.connect("scroll", (controlador, dx, dy) => {
    // La rueda del ratón cambia de página en TODA la tarjeta, no solo sobre la
    // cabecera. Antes exigía `contains_pointer()` de un controlador de movimiento
    // puesto en la cabecera (una franja de 18 px): sobre las filas de «Reciente»,
    // que es casi toda la tarjeta, la rueda no hacía nada, y de ahí el «a veces
    // funciona». Una página que se desplaza («Abiertas») se queda ella la rueda
    // mientras tenga lista que mover, bordes incluidos (ver `PaginaAbiertas`), así
    // que esto no la hace saltar de página al llegar al final.
    // Se consulta el evento original porque DISCRETE convierte también el
    // touchpad en pasos de rueda en el controlador.
    const evento = controlador.get_current_event() as Gdk.ScrollEvent | null
    const unidad = evento?.get_unit()
    let d = Math.abs(dx) > Math.abs(dy) ? dx : dy
    if (evento && unidad === Gdk.ScrollUnit.SURFACE) {
      // Fijar el eje por gesto: alternarlo entre eventos de una diagonal puede
      // invertir el sentido y devolvernos a la página anterior saltando la pausa.
      // Elegirlo con los deltas originales evita los empates de DISCRETE.
      if (ejeTouchpad === null) {
        const [deltaX, deltaY] = evento.get_deltas()
        ejeTouchpad = Math.abs(deltaX) > Math.abs(deltaY) ? "horizontal" : "vertical"
      }
      d = ejeTouchpad === "horizontal" ? dx : dy
    }
    if (d === 0 || visibles().length < 2) return false
    const sentido = d > 0 ? 1 : -1
    if (unidad === Gdk.ScrollUnit.SURFACE) {
      // Un gesto continuo genera muchos eventos: limitar los cambios en el
      // mismo sentido sin temporizadores ni exigir que se levanten los dedos.
      // Invertir el sentido o comenzar otro gesto permite cambiar de inmediato.
      const ahora = GLib.get_monotonic_time()
      if (sentido === ultimoSentidoTouchpad && ahora - instanteUltimoCambioTouchpad < PAUSA_TOUCHPAD_US) return true
      ultimoSentidoTouchpad = sentido
      instanteUltimoCambioTouchpad = ahora
    }
    paso(sentido)
    return true
  })
  raiz.add_controller(rueda)

  for (const p of paginas) {
    // Una página que se queda vacía mientras la miras cede su sitio; la que ACABA de tener
    // contenido y pasa a ser la de entrada se adelanta (abres un juego con Orion abierto).
    const baja = p.hayContenido?.subscribe(() => {
      if (!visibles().some(x => x.id === actual) || (prioritarias()[0] === p && p.hayContenido?.get())) irAPrimera()
      else pintar()
    })
    if (baja) onCleanup(baja)
  }
  onCleanup(orionVisible.subscribe(() => { if (orionVisible.get()) irAPrimera() }))

  irAPrimera()
  return raiz
}
