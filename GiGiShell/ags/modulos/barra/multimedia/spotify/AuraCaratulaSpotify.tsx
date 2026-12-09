import { onCleanup } from "ags"
import { Gtk } from "ags/gtk4"
import cairo from "gi://cairo"
import type { EstadoVisibilidadBarra } from "../../../../estado/visibilidadBarra"
import { estadoSpotify } from "../../../../servicios/multimedia/mpris"
import { topeFps } from "../../../../servicios/pantalla/fps"
import { bordeRgbCaratulaSpotify } from "../../../ajustes/preferences"
import { ANCHO_CARATULA } from "./CaratulaCompacta"
import { hslToRgb, rgbToHsl, paletaDeCaratula } from "../../../../servicios/multimedia/colorCaratula"
import { COLORES_ONDA_RGB } from "./coloresOnda"

// El aura toma los colores de la portada (hasta COLORES_AURA tonos distintos,
// con el dominante primero), vivos para que se vean sobre el fondo oscuro. Sin portada
// legible (o de red) queda la paleta suave de `coloresOnda.ts`.

// El aura va POR DEBAJO de la portada (que es opaca), así que solo se ve el tramo
// que sobresale: arranca pegada al borde derecho de la portada y se desvanece
// `ALCANCE_TRAS_PORTADA` px más allá, por encima del texto. La pastilla no tiene
// relleno a la izquierda, así que la portada ocupa x = 0..ANCHO_CARATULA.
const ALCANCE_TRAS_PORTADA = 40
const ANCHO_AURA = ANCHO_CARATULA + ALCANCE_TRAS_PORTADA
const VUELTA_SEGUNDOS = 8
// Colores de la portada que entran en el aura (los que la portada dé de sí).
const COLORES_AURA = 4
const FPS_MAXIMO = 30
// Opacidad máxima (1 = sólido), en el borde de la portada, y su caída hacia la derecha
// (posición 0 = borde de la portada, 1 = final del aura). En la punta queda algo de
// opacidad a propósito: es lo que deja ver el contorno ondulado.
const OPACIDAD = 0.75
const CAIDA = [[0, 1], [0.5, 0.6], [1, 0.25]]

/** Alcance relativo (0..1 del tramo tras la portada) del contorno a la altura `v` (0..1):
 * tres ondas senoidales que van en sentidos distintos. Solo senos (ni triángulos, ni
 * potencias, ni recortes con min/max, que dejarían aristas) y cada una avanza un número
 * ENTERO de ciclos por vuelta de `fase`, así que al reiniciarse el ciclo no hay salto.
 * Rango: 0,06..0,94. */
function perfil(v: number, fase: number): number {
  const vuelta = Math.PI * 2
  return 0.5
    + 0.2 * Math.sin((v * 2 + fase) * vuelta)
    + 0.14 * Math.sin((v * 3 - fase * 2) * vuelta)
    + 0.1 * Math.sin((v * 4 + fase * 3) * vuelta)
}

/** Capa sin entrada, animada por el reloj existente de la onda. Se apila bajo el contenido de la pastilla. */
export function crearAuraCaratulaSpotify(
  visibilidad: EstadoVisibilidadBarra,
  portada: { get(): boolean, subscribe(callback: () => void): () => void },
  caratula: { get(): string, subscribe(callback: () => void): () => void },
) {
  let fase = 0
  let acumulado = 0
  let degradadoDisponible = true
  let desmontado = false
  let colores: readonly (readonly [number, number, number])[] = COLORES_ONDA_RGB
  let rutaColores = "\0"
  const widget = new Gtk.DrawingArea({
    visible: false,
    canTarget: false,
    halign: Gtk.Align.START,
    widthRequest: ANCHO_AURA,
  })

  widget.set_draw_func((_area, cr, ancho, alto) => {
    if (!degradadoDisponible) return
    try {
      const angulo = fase * Math.PI * 2
      const alcance = Math.max(ancho, alto) / 2
      const dx = Math.cos(angulo) * alcance
      const dy = Math.sin(angulo) * alcance
      const color = new (cairo as any).LinearGradient(ancho / 2 - dx, alto / 2 - dy, ancho / 2 + dx, alto / 2 + dy)
      for (let indice = 0; indice <= colores.length; indice++) {
        const c = colores[indice % colores.length]
        color.addColorStopRGBA(indice / colores.length, c[0], c[1], c[2], 1)
      }
      // Contorno: sale del borde de la portada y su límite derecho sube y baja con
      // ondas, que se desplazan con `fase` (vueltas enteras de cada onda: cierra el ciclo).
      const borde = ANCHO_CARATULA
      const largo = ancho - borde
      cr.newPath()
      cr.moveTo(0, 0)
      for (let y = 0; y <= alto; y += 0.5) {
        cr.lineTo(borde + largo * perfil(y / alto, fase), y)
      }
      cr.lineTo(0, alto)
      cr.closePath()
      cr.clip()
      // Dentro del contorno, la opacidad cae hacia la derecha: más densa junto a
      // la portada y suave en las puntas.
      const mascara = new (cairo as any).LinearGradient(0, 0, ancho, 0)
      mascara.addColorStopRGBA(0, 0, 0, 0, OPACIDAD)
      for (const [posicion, opacidad] of CAIDA) {
        const f = borde / ancho + posicion * (1 - borde / ancho)
        mascara.addColorStopRGBA(f, 0, 0, 0, opacidad * OPACIDAD)
      }
      cr.setSource(color)
      cr.mask(mascara)
    } catch (_) {
      // Un binding sin gradientes, máscaras o recortes degrada a «sin aura» y deja de animar.
      degradadoDisponible = false
    }
  })

  // Solo se calcula con el aura a la vista y una vez por portada (la semilla
  // se memoriza por ruta y la comparten los monitores).
  const actualizarColores = () => {
    const origen = caratula.get()
    if (origen === rutaColores) return
    rutaColores = origen
    const archivo = origen.startsWith("file://") ? origen.slice(7) : origen
    const paleta = !archivo || archivo.startsWith("http") ? [] : paletaDeCaratula(archivo, COLORES_AURA)
    if (paleta.length === 0) {
      colores = COLORES_ONDA_RGB
    } else {
      // Cada color conserva su tono; se avivan (saturación y luz) para verse sobre el fondo oscuro.
      const vivos = paleta.map((rgb) => {
        const [h, s] = rgbToHsl(rgb)
        return hslToRgb([h, Math.min(0.9, Math.max(0.45, s)), 0.58]).map((v) => v / 255) as [number, number, number]
      })
      // Portada de un solo color: se le añade un tono análogo para que haya degradado.
      if (vivos.length === 1) {
        const [h, s] = rgbToHsl(paleta[0])
        vivos.push(hslToRgb([(h + 0.08) % 1, Math.min(0.9, Math.max(0.45, s)), 0.62]).map((v) => v / 255) as [number, number, number])
      }
      colores = vivos
    }
    widget.queue_draw()
  }

  const sincronizar = () => {
    // Visible también en pausa: solo se anima mientras suena (el reloj de la
    // onda se detiene en reposo), así que en pausa queda congelado y no cuesta nada.
    // Con la portada oculta no se dibuja ni se anima: cero coste.
    const mostrar = bordeRgbCaratulaSpotify.get() && portada.get()
      && estadoSpotify.get() != null && visibilidad.visible.get()
    if (widget.get_visible() === mostrar) return
    widget.set_visible(mostrar)
    acumulado = 0
    if (mostrar) actualizarColores()
  }

  const cancelarAjuste = bordeRgbCaratulaSpotify.subscribe(sincronizar)
  const cancelarSpotify = estadoSpotify.subscribe(sincronizar)
  const cancelarVisibilidad = visibilidad.visible.subscribe(sincronizar)
  const cancelarPortada = portada.subscribe(sincronizar)
  const cancelarCaratula = caratula.subscribe(() => { if (widget.get_visible()) actualizarColores() })
  sincronizar()

  onCleanup(() => {
    desmontado = true
    cancelarAjuste()
    cancelarSpotify()
    cancelarVisibilidad()
    cancelarPortada()
    cancelarCaratula()
  })

  return {
    widget,
    animar(delta: number) {
      if (desmontado || !widget.get_visible() || !degradadoDisponible) return
      fase = (fase + delta / VUELTA_SEGUNDOS) % 1
      acumulado += delta
      const periodo = 1 / topeFps(FPS_MAXIMO)
      if (acumulado < periodo) return
      acumulado %= periodo
      widget.queue_draw()
    },
  }
}
