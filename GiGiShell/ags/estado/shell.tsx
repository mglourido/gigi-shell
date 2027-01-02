import { createState, onCleanup } from "ags"
import { notifPanelVisible, openNotifPanel, closeNotifPanel } from "../modulos/notificaciones/store"
import type { IdSeccion } from "../modulos/ajustes/panel/secciones"
import GLib from "gi://GLib"

export const [calendarVisible, setCalendarVisible] = createState(false)
export function toggleCalendar() { setCalendarVisible(!calendarVisible.get()) }

export const [osdVisible, setOsdVisible] = createState(false)
export const [micOsdVisible, setMicOsdVisible] = createState(false)

// ── Panel visibility ─────────────────────────────────────────────────────────
// Cada panel tiene su propio estado. anyPanelVisible se deriva de ellos.
export const [powerMenuVisible, setPowerMenuVisible] = createState(false)
export const [quickSettingsVisible, setQuickSettingsVisible] = createState(false)
export const [functionsMenuVisible, setFunctionsMenuVisible] = createState(false)
export const [trayMenuVisible, setTrayMenuVisible] = createState(false)

// Ventana de ajustes general (abierta desde el engranaje de QuickSettings y desde el de las
// notificaciones). Es un overlay a pantalla completa e independiente del ciclo de vida de los
// paneles del bar.
export const [settingsPanelVisible, setSettingsPanelVisible] = createState(false)
// Sección abierta de Ajustes. Es de TODO el shell y no de cada ventana (hay una por monitor):
// así «abrir en Notificaciones» se aplica en cualquiera de ellas, y se conserva entre aperturas.
export const [seccionAjustes, setSeccionAjustes] = createState<IdSeccion>("account")
/** Abre Ajustes, en `seccion` si se indica o en la última que se estuviera viendo. */
export function openSettingsPanel(seccion?: IdSeccion) {
  if (seccion) setSeccionAjustes(seccion)
  cerrarPanelesParaAjustes()
  setSettingsPanelVisible(true)
}
export function alternarPanelAjustes() {
  if (settingsPanelVisible.get()) setSettingsPanelVisible(false)
  else openSettingsPanel()
}
// Integración de layer-shell y solicitudes concurrentes: docs/hyprland-modulos/utilidades/polkit.md.
export const [privilegedPromptActive, setPrivilegedPromptActive] = createState(false)
// Conserva el prompt activo hasta que finalice la última operación solapada.
let _privilegedCount = 0
export async function withPrivilegedPrompt<T>(fn: () => Promise<T>): Promise<T> {
  _privilegedCount++
  setPrivilegedPromptActive(true)
  try {
    return await fn()
  } finally {
    _privilegedCount = Math.max(0, _privilegedCount - 1)
    if (_privilegedCount === 0) setPrivilegedPromptActive(false)
  }
}

export const [qsView, setQsView] = createState<"main" | "wifi" | "bluetooth" | "display" | "audio" | "mic" | "camara">("main")
export const [infoSsid, setInfoSsid] = createState<string | null>(null)

// anyPanelVisible = true si CUALQUIER panel está abierto.
// La barra observa esto para no ocultarse mientras haya un panel abierto.
// Abrir un panel cierra el resto (exclusividad mutua).
import { orionVisible, hidePanel as cerrarOrion } from "../modulos/orion/state"

// ── Registro centralizado de paneles ─────────────────────────────────────────
// Única fuente de verdad para visibilidad agregada. Añade aquí cada panel que
// deba mantener visible la barra mientras está abierto.
type PanelState = { get: () => boolean; subscribe: (cb: () => void) => unknown }

const panelStates: PanelState[] = [
  powerMenuVisible,
  quickSettingsVisible,
  functionsMenuVisible,
  trayMenuVisible,
  notifPanelVisible,
  calendarVisible,
]

// Orion NO va en `panelStates` a propósito. Es una ventana OVERLAY propia,
// anclada abajo y con su keymode exclusivo: no cuelga de la barra ni se abre
// desde ella, así que retenerla desplegaba la barra cada vez que se abría el
// lanzador — dos cosas distintas pegadas por el registro. La barra sigue su
// propia regla (hover, pin, auto-ocultado) mientras Orion está abierto.

export const anyPanelVisible = {
  get: () => panelStates.some((s) => s.get()),
  subscribe: (cb: (v: boolean) => void) => {
    const notify = () => cb(panelStates.some((s) => s.get()))
    const bajas = panelStates
      .map((s) => s.subscribe(notify))
      .filter((baja): baja is () => void => typeof baja === "function")

    return () => bajas.forEach((baja) => baja())
  },
}

// ── Auto-cierre de paneles al salir el ratón ──────────────────────────────────
// Devuelve handlers onEnter/onLeave para un <Gtk.EventControllerMotion>. Al
// salir el puntero del panel se espera graceMs y se cierra; al volver a entrar
// se cancela. Centraliza el patrón que ya usaban MenuEnergia y NotificationPanel
// para que todos los paneles del bar se comporten igual.
//
// `visible` (opcional): el estado de visibilidad del panel. Con él se activan dos
// protecciones contra el auto-cierre espurio al abrir un panel desde OTRO panel
// (p.ej. el botón de notificaciones de QuickSettings, que cierra QS y abre el panel
// de notificaciones dejando un hueco entre el botón y el panel nuevo):
//   1. El ratón DEBE haber entrado en el panel al menos una vez antes de que un
//      "leave" pueda armar el cierre. Así, abrir un panel y no llegar a pasar el
//      ratón por encima nunca lo cierra solo.
//   2. Un "leave" disparado mientras el panel ya no es visible (unmap) se ignora,
//      evitando que un panel que se está cerrando arme un closeAllPanels tardío
//      que arrastre al panel recién abierto.
type BoolAccessor = { get: () => boolean; subscribe: (cb: () => void) => unknown }

export function panelAutoClose(close: () => void, graceMs = 300, visible?: BoolAccessor) {
  let timer: number | null = null
  let hasEntered = false
  let disposed = false
  const cancel = () => {
    if (timer !== null) { GLib.source_remove(timer); timer = null }
  }
  // Cada vez que el panel se abre, exige un nuevo "enter" real antes de auto-cerrar.
  const bajaVisible = visible
    ? visible.subscribe(() => {
      if (visible.get()) { hasEntered = false; cancel() }
    })
    : null

  const dispose = () => {
    if (disposed) return
    disposed = true
    cancel()
    if (typeof bajaVisible === "function") bajaVisible()
  }

  onCleanup(dispose)

  return {
    onEnter: () => { hasEntered = true; cancel() },
    onLeave: () => {
      cancel()
      if (visible && !hasEntered) return           // aún no se ha pasado el ratón por encima
      if (visible && !visible.get()) return         // el panel ya se está cerrando
      timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, graceMs, () => {
        timer = null
        try { close() } catch (error) { console.error("[paneles] no se pudo cerrar el panel:", error) }
        return GLib.SOURCE_REMOVE
      })
    },
    cancel,
    dispose,
  }
}

/** Un panel que falle al cerrarse no debe impedir cerrar los demás ni abrir otro. */
function cerrarSinInterrumpir(nombre: string, cerrar: () => void) {
  try { cerrar() } catch (error) { console.error(`[paneles] no se pudo cerrar ${nombre}:`, error) }
}

export function openPowerMenu() {
  cerrarSinInterrumpir("ajustes rápidos", () => setQuickSettingsVisible(false))
  cerrarSinInterrumpir("funciones", () => setFunctionsMenuVisible(false))
  cerrarSinInterrumpir("bandeja", () => setTrayMenuVisible(false))
  cerrarSinInterrumpir("notificaciones", closeNotifPanel)
  cerrarSinInterrumpir("calendario", () => setCalendarVisible(false))
  setPowerMenuVisible(true)
}

export function openQuickSettings() {
  cerrarSinInterrumpir("energía", () => setPowerMenuVisible(false))
  cerrarSinInterrumpir("funciones", () => setFunctionsMenuVisible(false))
  cerrarSinInterrumpir("bandeja", () => setTrayMenuVisible(false))
  setQuickSettingsVisible(true)
  cerrarSinInterrumpir("notificaciones", closeNotifPanel)
}

export function closeAllPanels() {
  cerrarSinInterrumpir("energía", () => setPowerMenuVisible(false))
  cerrarSinInterrumpir("ajustes rápidos", () => setQuickSettingsVisible(false))
  cerrarSinInterrumpir("funciones", () => setFunctionsMenuVisible(false))
  cerrarSinInterrumpir("bandeja", () => setTrayMenuVisible(false))
  cerrarSinInterrumpir("notificaciones", closeNotifPanel)
}

/** Cierra los paneles que NO están en `closeAllPanels`: el calendario y Orion.
 *
 * Viven fuera de ese registro porque no son paneles de la barra (Orion es una
 * ventana OVERLAY propia con su propio ciclo de vida, y el calendario se abre
 * desde el reloj), así que hay que cerrarlos aparte.
 */
export function cerrarPanelesNoBarra() {
  cerrarSinInterrumpir("calendario", () => setCalendarVisible(false))
  cerrarSinInterrumpir("Orion", () => { if (orionVisible.get()) cerrarOrion() })
}

/** Deja la pantalla libre antes de abrir la ventana de ajustes.
 *
 * Es una layer-shell OVERLAY anclada a los cuatro bordes: lo que quede
 * abierto no se ve, pero sigue vivo — reteniendo la barra por `anyPanelVisible`,
 * con sus temporizadores y sus sondeos corriendo — y reaparece intacto al cerrar
 * los ajustes, como si no se hubiera hecho nada. `closeAllPanels()` no basta:
 * Orion y el calendario no forman parte de él.
 */
export function cerrarPanelesParaAjustes() {
  closeAllPanels()
  cerrarPanelesNoBarra()
}

/** Abre el menú de energía cerrando los demás paneles, o lo cierra si ya está abierto. */
export function alternarMenuEnergia() {
  if (powerMenuVisible.get()) closeAllPanels()
  else openPowerMenu()
}

/** Abre Quick Settings cerrando los demás paneles, o lo cierra si ya está abierto. */
export function alternarQuickSettings() {
  if (quickSettingsVisible.get()) closeAllPanels()
  else openQuickSettings()
}

/** Abre las notificaciones cerrando los demás paneles, o las cierra si ya están abiertas. */
export function alternarPanelNotificaciones() {
  if (notifPanelVisible.get()) {
    closeNotifPanel()
  } else {
    closeAllPanels()
    openNotifPanel()
  }
}

// ── Toggle manual de la barra ────────────────────────────────────────────────
// La petición es global porque llega por IPC, pero cada Bar decide localmente si le
// corresponde comparando su salida con el monitor enfocado de Hyprland.
export const [solicitudAlternarBar, setSolicitudAlternarBar] = createState(0)

/** Invierte la visibilidad real: muestra y fija la barra si estaba oculta, o la
 * oculta aunque el auto-ocultado esté desactivado si estaba visible. */
export function alternarBarPorTecla() {
  setSolicitudAlternarBar(solicitudAlternarBar.get() + 1)
}

// ── Brillo ───────────────────────────────────────────────────────────────────
// El brillo vive en `display/brightness.ts` (dos backends: panel interno vía sysfs, o
// monitor externo vía DDC/CI). Se reexporta aquí porque este módulo es el hub de estado.
export {
  brightness,
  setBrightness,
  brightnessSupported,
  brightnessOsdVisible,
  showBrightnessOSD,
  brilloDetectado,
  applyBrightness,
  stepBrightness,
} from "../servicios/pantalla/brightness"
