// Franja fija de métricas (CPU / iGPU / RAM / GPU dedicada / VRAM) al pie de la
// sección Inicio de Orion: la vista y cuándo se sondea. El muestreo vive en
// `services/estadisticasHardware.ts`. En su propio archivo porque no comparte nada
// con la rejilla de apps favoritas de `favoritosFlow.tsx` más allá de montarse en
// la misma sección — ver `../HomeSection.tsx`.

import { Gtk } from "ags/gtk4"
import { type Accessor, onCleanup } from "ags"
import GObject from "gi://GObject"
import Pango from "gi://Pango"
import { ticInicio } from "../../../data/ticInicio"
import { orionVisible, activeSection } from "../../../state"
import {
  cpuPct, ramUsed, ramPct, iGpu, dGpu, vram, tituloDGpu, muestrear, reiniciarMuestreo,
} from "../../../services/estadisticasHardware"

export const ALTURA_FRANJA_SISTEMA = 58

// ── Polling ───────────────────────────────────────────────────────────────────
// Las stats (CPU/RAM/GPU) sólo se ven en la sección de inicio de Orion. Para no
// consumir en reposo, el poll sólo corre mientras Orion está visible Y en
// "inicio"; se para al cerrar o al cambiar de sección. En reposo el consumo es
// cero.

let _sondeando = false

function pollShouldRun(): boolean {
  return orionVisible.get() && activeSection.get() === "inicio"
}

// El reloj es el tic COMPARTIDO de Inicio (`data/ticInicio.ts`), no uno propio:
// así las métricas y la barra de progreso de "Sonando" se refrescan en el mismo
// despertar. `_sondeando` solo marca si el sondeo está activo.
ticInicio.subscribe(() => { if (_sondeando) muestrear() })

function startPolling() {
  if (_sondeando) return
  reiniciarMuestreo()
  muestrear()  // refresco inmediato para no mostrar datos rancios al abrir
  _sondeando = true
}

function stopPolling() {
  _sondeando = false
}

function syncPolling() {
  if (pollShouldRun()) startPolling()
  else stopPolling()
}

orionVisible.subscribe(syncPolling)
activeSection.subscribe(syncPolling)

// Pie de métricas fijo: Orion lo monta fuera del viewport desplazable y sólo
// aparece en Inicio, donde también vive el polling que alimenta estos datos.
interface TarjetaMetricaProps {
  titulo: string | Accessor<string>
  valor: Accessor<string>
  progreso: Accessor<number>
  color: string
  visible?: Accessor<boolean>
}

// La tarjeta NO pide ancho: se reparte el que le da la franja (el de Orion, fijo).
// Con un mínimo propio (antes 120 px) cada GPU que aparecía acercaba la fila al
// borde de la layer y, pasado el límite, la ensanchaba — y la layer no vuelve a
// encogerse sola. Las métricas se adaptan a Orion, nunca al revés.
const ContenedorTarjetaMetrica = GObject.registerClass(
  class ContenedorTarjetaMetrica extends Gtk.Widget {
    private contenido: Gtk.Widget | null = null

    establecerContenido(contenido: Gtk.Widget) {
      this.contenido?.unparent()
      this.contenido = contenido
      contenido.set_parent(this)
    }

    vfunc_measure(orientation: Gtk.Orientation, _forSize: number) {
      if (orientation === Gtk.Orientation.HORIZONTAL) {
        return [0, 0, -1, -1]
      }
      return this.contenido?.measure(Gtk.Orientation.VERTICAL, -1) ?? [0, 0, -1, -1]
    }

    vfunc_size_allocate(width: number, height: number, baseline: number) {
      this.contenido?.allocate(width, height, baseline, null)
    }
  },
)

function TarjetaMetrica({ titulo, valor, progreso, color, visible }: TarjetaMetricaProps) {
  const contenido = (
    <box
      cssClasses={["sys-card"]}
      orientation={Gtk.Orientation.VERTICAL}
      hexpand
    >
      <label label={titulo} cssClasses={["sys-label"]} halign={Gtk.Align.START} />
      <label
        cssClasses={["sys-val"]}
        halign={Gtk.Align.START}
        maxWidthChars={8}
        ellipsize={Pango.EllipsizeMode.END}
        label={valor}
      />
      <box cssClasses={["sys-bar"]}>
        <box
          cssClasses={["sys-fill", color]}
          hexpand
          css={progreso(valorActual => {
            const fraccion = Math.max(0, Math.min(1, valorActual))
            // Con backdrop-filter, GTK 4.24 puede invertir scaleX(0) al calcular
            // la máscara de las esquinas y acabar en SIGSEGV por límites infinitos.
            // Opacidad cero conserva la barra vacía sin una transformación singular.
            if (!Number.isFinite(fraccion) || fraccion === 0) {
              return ".sys-fill { opacity: 0; transform: none; }"
            }
            return `.sys-fill { transform-origin: left center; transform: scaleX(${fraccion}); }`
          })}
        />
      </box>
    </box>
  ) as unknown as Gtk.Widget

  const limite = new ContenedorTarjetaMetrica({ hexpand: true })
  limite.establecerContenido(contenido)
  // Se desemparenta aquí y no en un `vfunc_dispose`: GTK lo vuelve a llamar al finalizar, ya en
  // plena recogida de basura, donde GJS no ejecuta JS y lo denuncia con un CRITICAL.
  onCleanup(() => contenido.unparent())
  if (visible) {
    const sincronizarVisibilidad = () => { limite.visible = visible.get() }
    sincronizarVisibilidad()
    onCleanup(visible.subscribe(sincronizarVisibilidad))
  }
  return limite
}

export function SystemStats() {
  const grid = new Gtk.Grid({
    columnHomogeneous: true,
    columnSpacing: 5,
    hexpand: true,
  })
  grid.attach(TarjetaMetrica({
    titulo: "CPU",
    valor: cpuPct(valor => `${valor}%`),
    progreso: cpuPct(valor => valor / 100),
    color: "sf-blue",
  }), 0, 0, 1, 1)
  grid.attach(TarjetaMetrica({
    titulo: "iGPU",
    valor: iGpu(g => g.texto),
    progreso: iGpu(g => g.pct / 100),
    color: "sf-pink",
    visible: iGpu(g => g.visible),
  }), 1, 0, 1, 1)
  grid.attach(TarjetaMetrica({
    titulo: "RAM",
    valor: ramUsed(valor => `${valor}G`),
    progreso: ramPct(valor => valor / 100),
    color: "sf-teal",
  }), 2, 0, 1, 1)
  grid.attach(TarjetaMetrica({
    titulo: tituloDGpu,
    valor: dGpu(g => g.texto),
    progreso: dGpu(g => g.pct / 100),
    color: "sf-pink",
    visible: dGpu(g => g.visible),
  }), 3, 0, 1, 1)
  grid.attach(TarjetaMetrica({
    titulo: "VRAM",
    valor: vram(g => g.texto),
    progreso: vram(g => g.pct / 100),
    color: "sf-amber",
    visible: vram(g => g.visible),
  }), 4, 0, 1, 1)

  return (
    <box
      cssClasses={["sys-strip", "sys-strip-fixed"]}
      hexpand
      heightRequest={ALTURA_FRANJA_SISTEMA}
      visible={activeSection(section => section === "inicio")}
    >
      {grid as unknown as any}
    </box>
  )
}
