import { createState } from "ags"
import GLib from "gi://GLib"
import AstalHyprland from "gi://AstalHyprland"

// Los llamadores (botón de encendido y apagado preventivo) ejecutan la acción por su cuenta.
// El margen retira el aviso si perdemos su cierre, por ejemplo tras un hyprctl reload.
const MARGEN_CIERRE_MS = 2500
/** Cadencia de arranque, solo hasta que la barra tiene ancho y se puede calcular la justa. */
const TICK_INICIAL_MS = 50

interface DescripcionAccion { icono: string; texto: string }

// Sólo las acciones que el Lua protege con cuenta atrás (CON_CUENTA_ATRAS).
const ACCIONES: Record<string, DescripcionAccion> = {
  apagar: { icono: "󰐥", texto: "Apagando el equipo" },
  reiniciar: { icono: "󰜉", texto: "Reiniciando el equipo" },
  suspender: { icono: "󰏤", texto: "Suspendiendo el equipo" },
  hibernar: { icono: "󰒲", texto: "Hibernando el equipo" },
  cerrarSesion: { icono: "󰍃", texto: "Cerrando la sesión" },
}

export interface OpcionesCuentaAtras {
  /** Clave de ACCIONES. */
  accion: string
  segundos: number
  /** Identifica al dueño: cerrarCuentaAtras solo cierra la cuenta con su mismo id. */
  id: string
  ayuda: string
  /** Pide cancelar a quien lleva la cuenta. Si falla, el overlay sigue: la acción también. */
  cancelar: () => unknown
}

interface CuentaActiva {
  accion: DescripcionAccion
  id: string
  ayuda: string
  cancelar: () => unknown
  /** Monotónico, en µs (GLib.get_monotonic_time). */
  fin: number
  totalUs: number
  /** Conector del monitor enfocado al abrirla: sólo esa ventana coge el teclado. */
  monitor: string
}

const [cuenta, setCuenta] = createState<CuentaActiva | null>(null)
const [restanteUs, setRestanteUs] = createState(0)
export { cuenta, restanteUs }

let tick: number | null = null
let tickAjustado = false
let cierreSeguridad: number | null = null
let cancelando: CuentaActiva | null = null
const cadencias = new Set<(duracionS: number) => number>()

/** Cada vista calcula su cadencia a partir del tamaño y refresco que puede mostrar. */
export function registrarCadencia(medir: (duracionS: number) => number): () => void {
  cadencias.add(medir)
  return () => { cadencias.delete(medir) }
}

function programarTick(fin: number, totalUs: number, intervaloMs: number) {
  if (tick !== null) clearInterval(tick)
  tick = setInterval(() => {
    setRestanteUs(Math.max(0, fin - GLib.get_monotonic_time()))
    if (tickAjustado) return
    let intervalo = 0
    for (const medir of cadencias) {
      const ms = medir(totalUs / 1e6)
      if (ms > 0) intervalo = intervalo ? Math.min(intervalo, ms) : ms
    }
    if (!intervalo) return
    tickAjustado = true
    if (intervalo !== intervaloMs) programarTick(fin, totalUs, intervalo)
  }, intervaloMs)
}

function pararTemporizadores() {
  if (tick !== null) clearInterval(tick)
  if (cierreSeguridad !== null) clearTimeout(cierreSeguridad)
  tick = cierreSeguridad = null
}

function monitorEnfocado(): string {
  try {
    return AstalHyprland.get_default()?.get_focused_monitor()?.name ?? ""
  } catch (_) {
    return ""
  }
}

/** Abre (o reinicia) la cuenta atrás. Devuelve false si la acción no se conoce. */
export function mostrarCuentaAtras({ accion, segundos, id, ayuda, cancelar }: OpcionesCuentaAtras): boolean {
  if (!Object.hasOwn(ACCIONES, accion) || !Number.isFinite(segundos) || segundos <= 0) return false
  const descripcion = ACCIONES[accion]
  const totalUs = Math.round(segundos * 1_000_000)
  const fin = GLib.get_monotonic_time() + totalUs
  const activa = cuenta.get()
  if (activa && activa.id !== id && activa.fin > fin) return true
  pararTemporizadores()
  setRestanteUs(totalUs)
  const nueva = { accion: descripcion, id, ayuda, cancelar, fin, totalUs, monitor: monitorEnfocado() }
  setCuenta(nueva)
  tickAjustado = false
  programarTick(fin, totalUs, TICK_INICIAL_MS)
  cierreSeguridad = setTimeout(() => cerrarSiSigueActiva(nueva), segundos * 1000 + MARGEN_CIERRE_MS)
  return true
}

function cerrarSiSigueActiva(activa: CuentaActiva) {
  if (cuenta.get() !== activa) return
  pararTemporizadores()
  setCuenta(null)
}

export function cerrarCuentaAtras(id: string) {
  const activa = cuenta.get()
  if (activa?.id === id) cerrarSiSigueActiva(activa)
}

/** Solo una cancelación en vuelo por cuenta. Su respuesta pertenece a esa instancia. */
export async function pedirCancelacion() {
  const activa = cuenta.get()
  if (!activa || cancelando === activa) return
  cancelando = activa
  try {
    await activa.cancelar()
    cerrarSiSigueActiva(activa)
  } catch (e) {
    console.error("[cuenta-atras] no se pudo cancelar:", e)
  } finally {
    if (cancelando === activa) cancelando = null
  }
}
