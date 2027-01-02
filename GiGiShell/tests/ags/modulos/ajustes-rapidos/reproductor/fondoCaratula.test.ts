import assert from "node:assert/strict"
import { afterEach, test } from "node:test"
import { createState, onCleanup } from "../../../_gtk.ts"
import { desmontar } from "../../_dobles.ts"
import { simular } from "../../../servicios/energia/_falsos.ts"

const pixbufs: string[] = []
const semillas: string[] = []
let fallaLectura = false
let fallaGradiente = false

class Picture {
  paintable: unknown = "inicial"
  set_content_fit() {}
  set_can_shrink() {}
  set_hexpand() {}
  set_vexpand() {}
  set_margin_bottom() {}
  set_paintable(paintable: unknown) { this.paintable = paintable }
}
class ScrolledWindow {
  child: unknown
  set_policy() {}
  set_propagate_natural_height() {}
  set_min_content_height() {}
  set_max_content_height() {}
  set_hexpand() {}
  set_child(child: unknown) { this.child = child }
}
class DrawingArea {
  dibujar?: (area: unknown, cr: any, width: number, height: number) => void
  colas = 0
  set_can_target() {}
  set_halign() {}
  set_valign() {}
  set_hexpand() {}
  set_vexpand() {}
  set_content_width() {}
  set_content_height() {}
  add_css_class() {}
  set_draw_func(fn: (area: unknown, cr: any, width: number, height: number) => void) { this.dibujar = fn }
  queue_draw() { this.colas++ }
}
class Overlay {
  hijo: unknown
  overlays: unknown[] = []
  set_child(hijo: unknown) { this.hijo = hijo }
  add_overlay(hijo: unknown) { this.overlays.push(hijo) }
}

simular({
  ags: { createState, onCleanup },
  "ags/gtk4": {
    Gtk: {
      Picture, ScrolledWindow, DrawingArea, Overlay,
      ContentFit: { COVER: 1 }, PolicyType: { NEVER: 0 }, Align: { FILL: 1 },
    },
    Gdk: { Texture: { new_for_pixbuf: (pixbuf: unknown) => ({ pixbuf }) } },
  },
  "gi://GdkPixbuf": {
    default: { Pixbuf: { new_from_file: (ruta: string) => {
      pixbufs.push(ruta)
      if (fallaLectura) throw new Error("imagen inválida")
      return { ruta }
    } } },
  },
  "gi://cairo": {
    default: { LinearGradient: class {
      addColorStopRGBA() { if (fallaGradiente) throw new Error("binding sin paradas") }
    } },
  },
  "../../../servicios/multimedia/colorCaratula": {
    ACENTO_MEDIA_PREDETERMINADO: "#89b4fa",
    semillaDeCaratula: (ruta: string) => { semillas.push(ruta); return `rgb(${ruta.length}, 2, 3)` },
  },
})

const { crearFondoCaratula } = await import("../../../../../ags/modulos/ajustes-rapidos/reproductor/fondoCaratula.ts")

afterEach(() => {
  desmontar()
  pixbufs.length = 0
  semillas.length = 0
  fallaLectura = false
  fallaGradiente = false
})

test("vacío y URLs remotas limpian la imagen sin intentar leer archivos", () => {
  const [caratula, poner] = createState("")
  const { fondo } = crearFondoCaratula(caratula, 120) as any
  const imagen = fondo.hijo.child
  assert.equal(imagen.paintable, null)

  poner("https://ejemplo.test/portada.jpg")
  assert.equal(imagen.paintable, null)
  assert.deepEqual(pixbufs, [])
  assert.deepEqual(semillas, [])
})

test("carga rutas locales y normaliza file:// antes de leer y calcular el acento", () => {
  const [caratula, poner] = createState("/tmp/portada.jpg")
  const { fondo, acento } = crearFondoCaratula(caratula, 120) as any
  const imagen = fondo.hijo.child
  assert.deepEqual(imagen.paintable, { pixbuf: { ruta: "/tmp/portada.jpg" } })
  assert.equal(acento.get(), "rgb(16, 2, 3)")

  poner("file:///tmp/otra.jpg")
  assert.deepEqual(imagen.paintable, { pixbuf: { ruta: "/tmp/otra.jpg" } })
  assert.equal(acento.get(), "rgb(13, 2, 3)")
  assert.deepEqual(pixbufs, ["/tmp/portada.jpg", "/tmp/otra.jpg"])
  assert.deepEqual(semillas, ["/tmp/portada.jpg", "/tmp/otra.jpg"])
})

test("una lectura local fallida limpia la imagen y conserva el último acento válido", () => {
  const [caratula, poner] = createState("/tmp/ok.jpg")
  const { fondo, acento } = crearFondoCaratula(caratula, 120) as any
  const imagen = fondo.hijo.child
  const acentoValido = acento.get()

  fallaLectura = true
  poner("/tmp/rota.jpg")
  assert.equal(imagen.paintable, null)
  assert.equal(acento.get(), acentoValido)
  assert.deepEqual(semillas, ["/tmp/ok.jpg"])
})

test("al fallar LinearGradient pinta el scrim plano y cada cambio invalida el dibujo", () => {
  const [caratula, poner] = createState("/tmp/portada.jpg")
  const { fondo } = crearFondoCaratula(caratula, 120) as any
  const filtro = fondo.overlays[0] as DrawingArea
  const fuentes: unknown[][] = []
  let pinturas = 0
  const cr = {
    setSource: (fuente: unknown) => fuentes.push([fuente]),
    setSourceRGBA: (...rgba: number[]) => fuentes.push(rgba),
    paint: () => pinturas++,
  }

  fallaGradiente = true
  filtro.dibujar!(filtro, cr, 240, 120)
  assert.deepEqual(fuentes, [[0, 0, 0, 0.7]])
  assert.equal(pinturas, 1)

  poner("")
  assert.equal(filtro.colas, 1)
  fuentes.length = 0
  filtro.dibujar!(filtro, cr, 240, 120)
  assert.deepEqual(fuentes, [], "sin carátula no se dibuja el scrim")
})
