import { Gtk, Gdk } from "ags/gtk4"
import { onCleanup, type Accessor } from "ags"
import { tonosDeAcento } from "../../../servicios/multimedia/colorCaratula"
import { topeFps } from "../../../servicios/pantalla/fps"
import { powerSaveActive } from "../../../servicios/energia/powerState"
import { pintarOndasProgreso } from "../componentes/ondasProgreso"
import type { usarProgreso } from "./progreso"

// El CSS devuelve la altura de las ondas y la holgura del tirador al layout.
const PROGRESO_ALTO = 20
const PROGRESO_BARRA = 4
const TIRADOR_R = 5.5
const TIRADOR_R_ACTIVO = 6.5
const PROGRESO_HOLGURA = Math.ceil(TIRADOR_R_ACTIVO - PROGRESO_BARRA / 2)
const ONDA_FPS = 60
const ONDA_FPS_AHORRO = 30

export function crearBarraProgreso(
  progreso: ReturnType<typeof usarProgreso>,
  acento: Accessor<string>,
  reproduciendo: Accessor<boolean>,
  panelVisible: Accessor<boolean>,
) {
  let hover = false
  let tiempoOndas = 0
  // La amplitud pasa gradualmente de 0 a 1 al reanudar.
  let energiaOndas = 0
  let ultimoFrameOndas = 0
  let acumuladoOndas = 0
  let idTickOndas: number | null = null

  const lienzo = new Gtk.DrawingArea()
  lienzo.set_hexpand(true)
  lienzo.set_content_width(1)
  lienzo.set_content_height(PROGRESO_ALTO + PROGRESO_HOLGURA)
  lienzo.add_css_class("qs-media-progress-ondas")
  lienzo.set_draw_func((_area, cr, width, height) => {
    const altoBarra = PROGRESO_BARRA
    const radioBarra = Math.min(altoBarra / 2, 3)
    const rectanguloRedondeado = (x: number, y: number, w: number, h: number) => {
      const r = Math.min(radioBarra, w / 2, h / 2)
      cr.newPath()
      cr.arc(x + w - r, y + r, r, -Math.PI / 2, 0)
      cr.arc(x + w - r, y + h - r, r, 0, Math.PI / 2)
      cr.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI)
      cr.arc(x + r, y + r, r, Math.PI, 1.5 * Math.PI)
      cr.closePath()
    }

    // La barra deja sitio arriba para las ondas y abajo para el tirador.
    const y = Math.max(0, height - altoBarra - PROGRESO_HOLGURA)
    // El fondo claro contrasta también con el relleno azul marino.
    rectanguloRedondeado(0, y, width, altoBarra)
    cr.setSourceRGBA(1, 1, 1, 0.39)
    cr.fill()

    const tonos = tonosDeAcento(acento.get())
    const [r, g, b] = tonos.acento

    // Pinta el tirador encima de la barra, incluso en el 0 %.
    const pintarTirador = () => {
      if (!progreso.buscable.get()) return
      const radio = progreso.arrastre.get() !== null || hover ? TIRADOR_R_ACTIVO : TIRADOR_R
      // El centro queda dentro del lienzo para conservar todo el círculo.
      const cx = Math.max(radio, Math.min(width - radio, anchoRelleno))
      const cy = y + altoBarra / 2
      cr.newPath()
      cr.arc(cx, cy, radio, 0, 2 * Math.PI)
      cr.setSourceRGBA(1, 1, 1, 1)
      cr.fill()
      cr.newPath()
      cr.arc(cx, cy, radio - 1.5, 0, 2 * Math.PI)
      cr.setSourceRGBA(r / 255, g / 255, b / 255, 1)
      cr.fill()
    }

    const fraccion = progreso.arrastre.get() ?? progreso.fraccion.get()
    const anchoRelleno = Math.max(0, Math.min(width, width * fraccion))
    if (anchoRelleno <= 0) { pintarTirador(); return }
    if (energiaOndas >= 0.004) {
      pintarOndasProgreso(cr, anchoRelleno, y, altoBarra, tiempoOndas, energiaOndas, tonos.ondas)
    }
    rectanguloRedondeado(0, y, anchoRelleno, altoBarra)
    cr.setSourceRGBA(r / 255, g / 255, b / 255, 1)
    cr.fill()

    pintarTirador()
  })

  // GestureDrag también emite begin/end para un clic sin desplazamiento.
  const fraccionEnX = (x: number): number => {
    const ancho = lienzo.get_width()
    if (ancho <= 0) return 0
    return Math.max(0, Math.min(1, x / ancho))
  }

  let inicioArrastreX = 0
  const gesto = new Gtk.GestureDrag()
  gesto.set_button(Gdk.BUTTON_PRIMARY)
  gesto.connect("drag-begin", (_g, x) => {
    if (!progreso.buscable.get()) return
    inicioArrastreX = x
    progreso.previsualizar(fraccionEnX(x))
  })
  gesto.connect("drag-update", (_g, dx) => {
    if (progreso.arrastre.get() !== null) progreso.previsualizar(fraccionEnX(inicioArrastreX + dx))
  })
  gesto.connect("drag-end", (_g, dx) => progreso.buscar(fraccionEnX(inicioArrastreX + dx)))
  lienzo.add_controller(gesto)

  const punteroProgreso = new Gtk.EventControllerMotion()
  punteroProgreso.connect("enter", () => { hover = true; lienzo.queue_draw() })
  punteroProgreso.connect("leave", () => { hover = false; lienzo.queue_draw() })
  lienzo.add_controller(punteroProgreso)

  const frameOndas = (_widget: Gtk.Widget, reloj: Gdk.FrameClock): boolean => {
    const ahoraUs = reloj.get_frame_time()
    const transcurrido = ultimoFrameOndas ? (ahoraUs - ultimoFrameOndas) / 1e6 : 1 / 60
    ultimoFrameOndas = ahoraUs
    acumuladoOndas += Math.min(0.1, transcurrido)
    // Con 2 ms de margen: los frames no caen clavados y, sin él, una pantalla de 60 Hz se
    // quedaría justo por debajo del intervalo y pintaría a 30.
    if (acumuladoOndas < 1 / topeFps(powerSaveActive.get() ? ONDA_FPS_AHORRO : ONDA_FPS) - 0.002) return true
    const delta = acumuladoOndas
    acumuladoOndas = 0
    tiempoOndas += delta

    const objetivo = reproduciendo.get() ? 1 : 0
    energiaOndas += (objetivo - energiaOndas) * (1 - Math.exp(-delta / 0.24))
    lienzo.queue_draw()

    if (objetivo === 0 && energiaOndas < 0.004) {
      energiaOndas = 0
      lienzo.queue_draw()
      idTickOndas = null
      return false
    }
    return true
  }

  const sincronizarOndas = () => {
    const necesario = panelVisible.get() && progreso.disponible.get()
      && (reproduciendo.get() || energiaOndas > 0)
    if (necesario && idTickOndas === null) {
      ultimoFrameOndas = 0
      acumuladoOndas = 0
      idTickOndas = lienzo.add_tick_callback(frameOndas)
    } else if (!necesario && idTickOndas !== null) {
      lienzo.remove_tick_callback(idTickOndas)
      idTickOndas = null
      // Al reabrir en pausa, la onda debe partir plana.
      if (!reproduciendo.get()) energiaOndas = 0
    }
  }

  const repintar = () => lienzo.queue_draw()
  const soltar = [
    progreso.fraccion.subscribe(repintar),
    progreso.buscable.subscribe(repintar),
    progreso.arrastre.subscribe(repintar),
    acento.subscribe(repintar),
    reproduciendo.subscribe(sincronizarOndas),
    progreso.disponible.subscribe(sincronizarOndas),
    panelVisible.subscribe(sincronizarOndas),
  ]
  sincronizarOndas()
  onCleanup(() => {
    for (const limpiar of soltar) limpiar()
    if (idTickOndas !== null) lienzo.remove_tick_callback(idTickOndas)
  })
  return lienzo
}
