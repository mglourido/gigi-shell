import { Gtk, Gdk } from "ags/gtk4"
import { createState, onCleanup, type Accessor } from "ags"
import GdkPixbuf from "gi://GdkPixbuf"
import cairo from "gi://cairo"
import { ACENTO_MEDIA_PREDETERMINADO, semillaDeCaratula } from "../../../servicios/multimedia/colorCaratula"

export function crearFondoCaratula(caratula: Accessor<string>, alto: number) {
  const [acento, setAcento] = createState<string>(ACENTO_MEDIA_PREDETERMINADO)

  const imagen = new Gtk.Picture()
  imagen.set_content_fit(Gtk.ContentFit.COVER)
  imagen.set_can_shrink(true)
  imagen.set_hexpand(true)
  imagen.set_vexpand(true)
  // Cubre la unión de portada y filtro bajo el borde a escala fraccional.
  imagen.set_margin_bottom(1)

  // El visor limita el tamaño natural de la portada al alto de la tarjeta.
  const visor = new Gtk.ScrolledWindow()
  visor.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.NEVER)
  visor.set_propagate_natural_height(false)
  visor.set_min_content_height(alto)
  visor.set_max_content_height(alto)
  visor.set_hexpand(true)
  visor.set_child(imagen)

  function aplicarCaratula() {
    const ruta = caratula.get()
    if (!ruta || ruta.startsWith("http")) {
      imagen.set_paintable(null)
      return
    }

    const archivo = ruta.startsWith("file://") ? ruta.slice(7) : ruta
    try {
      imagen.set_paintable(Gdk.Texture.new_for_pixbuf(GdkPixbuf.Pixbuf.new_from_file(archivo)))
      setAcento(semillaDeCaratula(archivo))
    } catch { imagen.set_paintable(null) }
  }

  // El margen inferior negativo cubre el redondeo a escala fraccional.
  const filtro = new Gtk.DrawingArea()
  filtro.set_can_target(false)
  filtro.set_halign(Gtk.Align.FILL)
  filtro.set_valign(Gtk.Align.FILL)
  filtro.set_hexpand(true)
  filtro.set_vexpand(true)
  filtro.set_content_width(1)
  filtro.set_content_height(alto)
  filtro.add_css_class("qs-media-bleed")
  filtro.set_draw_func((_area, cr, width, height) => {
    if (!caratula.get()) return
    // Dos degradados negros. Cada parada indica la posición y la luz que pasa.
    const oscurecer = (x: number, y: number, paradas: [number, number][]) => {
      const grad = new (cairo as any).LinearGradient(0, 0, x, y)
      for (const [en, luz] of paradas) grad.addColorStopRGBA(en, 0, 0, 0, 1 - luz)
      cr.setSource(grad)
      cr.paint()
    }
    try {
      oscurecer(0, height, [[0, 0.5], [0.23, 0.49], [0.38, 0.46], [0.57, 0.4], [0.92, 0.19], [1, 0.15]])
      oscurecer(width, 0, [[0, 0.5], [0.06, 0.53], [0.2, 0.64], [0.35, 0.87], [0.5, 1],
        [0.65, 0.9], [0.8, 0.67], [0.94, 0.53], [1, 0.5]])
    } catch (_) {
      // Fallback si el binding de GJS no expone LinearGradient: scrim plano.
      cr.setSourceRGBA(0, 0, 0, 0.7)
      cr.paint()
    }
  })
  const soltar = caratula.subscribe(() => {
    aplicarCaratula()
    filtro.queue_draw()
  })
  aplicarCaratula()
  onCleanup(soltar)

  // El scrim toma la asignación del fondo y cubre su última fila de píxeles.
  const fondo = new Gtk.Overlay()
  fondo.set_child(visor)
  fondo.add_overlay(filtro)
  return { fondo, acento }
}
