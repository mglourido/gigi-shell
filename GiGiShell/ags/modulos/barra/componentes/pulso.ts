// Pulso de opacidad de los avisos de la barra (micro/cámara/captura en uso, batería cargando
// o baja), movido por UN temporizador compartido a pocos fps en vez de por CSS.
//
// Eran `animation: … infinite` en el stylesheet, y una animación CSS infinita engancha el
// reloj de frames de GTK a la tasa del monitor —240 Hz aquí— todo el tiempo que se ve: horas
// con el portátil cargando o en una videollamada, para un parpadeo de 1 s. CSS no admite tope
// de fps; un temporizador sí. Con 30 fps la curva se ve igual de suave y cuesta 30 redibujados
// por segundo, no 240, y ni un tick del reloj de frames.
//
// El temporizador vive solo mientras algún widget registrado está MAPEADO, ACTIVO y con su
// barra a la vista (la barra retraída sigue mapeada: baja con un margen negativo y opacidad 0,
// ver `.bar-hidden` en `_barra.scss`). Todos los pulsos comparten fase, así que dos avisos a la
// vez laten juntos en lugar de a destiempo.
import GLib from "gi://GLib"
import { Gtk } from "ags/gtk4"
import { onCleanup } from "ags"
import { obtenerControlVisibilidadBarra, type EstadoBooleanoReactivo } from "../../../estado/visibilidadBarra"
import { suscribirTopeFps, topeFps } from "../../../servicios/pantalla/fps"

/** Curvas heredadas de los antiguos `@keyframes`: periodo y opacidad en el valle. */
const CURVAS = {
  captura: { periodoMs: 1000, minimo: 0.4 },
  carga: { periodoMs: 900, minimo: 0.25 },
  bateriaBaja: { periodoMs: 1400, minimo: 0.25 },
} as const
export type TipoPulso = keyof typeof CURVAS

/** Tope propio: un latido de ~1 s no gana nada por encima de 30 fps. */
const FPS_PULSO = 30

interface Registro {
  tipo: TipoPulso
  activo: EstadoBooleanoReactivo | null
  barraVisible: EstadoBooleanoReactivo | null
}

const mapeados = new Map<Gtk.Widget, Registro>()
let fuente: number | null = null
let intervaloMs = 0
let bajaTope: (() => void) | null = null

const late = (r: Registro) => (r.activo?.get() ?? true) && (r.barraVisible?.get() ?? true)

function opacidad(tipo: TipoPulso, ahoraMs: number): number {
  const { periodoMs, minimo } = CURVAS[tipo]
  // Coseno: 1 en los extremos del periodo y `minimo` a la mitad, como `ease-in-out` 0-50-100 %.
  const fase = (ahoraMs % periodoMs) / periodoMs
  return minimo + (1 - minimo) * (0.5 + 0.5 * Math.cos(2 * Math.PI * fase))
}

function pintar(): boolean {
  const ahoraMs = GLib.get_monotonic_time() / 1000
  for (const [widget, r] of mapeados) {
    if (late(r)) widget.set_opacity(opacidad(r.tipo, ahoraMs))
  }
  return GLib.SOURCE_CONTINUE
}

function parar() {
  if (fuente !== null) GLib.source_remove(fuente)
  fuente = null
}

/** Arranca, para o reajusta el temporizador según lo registrado y el tope vigente. */
function sincronizar() {
  const necesario = [...mapeados.values()].some(late)
  if (!necesario) {
    parar()
    bajaTope?.()
    bajaTope = null
    return
  }
  bajaTope ??= suscribirTopeFps(sincronizar)
  const intervalo = Math.round(1000 / topeFps(FPS_PULSO))
  if (fuente !== null && intervalo === intervaloMs) return
  parar()
  intervaloMs = intervalo
  fuente = GLib.timeout_add(GLib.PRIORITY_DEFAULT, intervaloMs, pintar)
}

/**
 * Hace latir `widget` mientras esté mapeado y, si se da, mientras `activo` sea cierto (el micro
 * silenciado no late). Con el pulso parado el widget vuelve a opacidad 1. Se llama desde el `$`
 * del widget, dentro de su ámbito: la baja va por `onCleanup`.
 */
export function pulsar(widget: Gtk.Widget, tipo: TipoPulso, activo: EstadoBooleanoReactivo | null = null) {
  const bajas: (() => void)[] = []
  const reponer = () => {
    const r = mapeados.get(widget)
    if (!r || !late(r)) widget.set_opacity(1)
    sincronizar()
  }

  const alMapear = () => {
    // La barra se averigua por su ventana: así ningún indicador tiene que recibir el control
    // de visibilidad solo para esto. Fuera de una barra (sin `gdkmonitor`) late siempre.
    const monitor = (widget.get_root() as any)?.gdkmonitor
    const registro: Registro = {
      tipo,
      activo,
      barraVisible: monitor ? obtenerControlVisibilidadBarra(monitor).visible : null,
    }
    mapeados.set(widget, registro)
    if (activo) bajas.push(activo.subscribe(reponer))
    if (registro.barraVisible) bajas.push(registro.barraVisible.subscribe(reponer))
    reponer()
  }
  const alDesmapear = () => {
    bajas.splice(0).forEach((baja) => baja())
    mapeados.delete(widget)
    widget.set_opacity(1)
    sincronizar()
  }

  const idMap = widget.connect("map", alMapear)
  const idUnmap = widget.connect("unmap", alDesmapear)
  if (widget.get_mapped()) alMapear()
  onCleanup(() => {
    widget.disconnect(idMap)
    widget.disconnect(idUnmap)
    if (mapeados.has(widget)) alDesmapear()
  })
}
