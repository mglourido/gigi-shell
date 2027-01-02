import type { StoredNotification } from "../store"
// Qué aviso cierra a cuál lo declara cada aviso en `config/avisos-sistema.json` (`anula`).
import { anulaA } from "../rules/catalogoSistema.ts"

const DURACION_POPUP_MS = 5500
const DURACION_POPUP_SISTEMA_MS = 10000
const DURACION_POPUP_CON_ACCION_MS = 20000
const DURACION_MAXIMA_POPUP_MS = 60000
export { DURACION_MAXIMA_POPUP_MS }

export function obtenerAccionesVisibles(notificacion: StoredNotification): StoredNotification["actions"] {
  return (notificacion.actions ?? []).filter((accion) =>
    accion.id !== "default" && accion.label.trim() !== ""
  )
}

// Mismo tope que la tarjeta del panel (`panel/item/AccionesDbus.tsx`): más de tres
// botones no caben en los 336 px útiles del popup sin ensanchar la superficie.
export const MAXIMO_BOTONES_POPUP = 3

export interface AccionesPopup {
  /** Primera acción visible: la que dispara el clic derecho. `undefined` si no hay. */
  principal: StoredNotification["actions"][number] | undefined
  /** Acciones a pintar como botones. Vacío cuando hay una sola o ninguna. */
  botones: StoredNotification["actions"]
  /** Pista de texto «▸ clic derecho · …»: solo con exactamente una acción. */
  mostrarPista: boolean
}

// Reparto puro entre gesto y botones; contrato visual en docs/hyprland-modulos/notificaciones/README.md.
export function resolverAccionesPopup(notificacion: StoredNotification): AccionesPopup {
  const visibles = obtenerAccionesVisibles(notificacion).slice(0, MAXIMO_BOTONES_POPUP)
  return {
    principal: visibles[0],
    botones: visibles.length > 1 ? visibles : [],
    mostrarPista: visibles.length === 1,
  }
}

/** Duraciones por defecto, en ms. Son el suelo de cada familia de popup, no un valor fijo:
 *  ver `calcularDuracionPopup`. Ajustes > Notificaciones > General las sobrescribe. */
export interface DuracionesPopup {
  /** Notificación corriente de una app, sin acciones. */
  normal: number
  /** Aviso del sistema (`x-gigishell-source:system`) sin acciones. */
  sistema: number
  /** Cualquier popup con botones de acción. */
  conAcciones: number
}

export const DURACIONES_POPUP_PREDETERMINADAS: DuracionesPopup = {
  normal: DURACION_POPUP_MS,
  sistema: DURACION_POPUP_SISTEMA_MS,
  conAcciones: DURACION_POPUP_CON_ACCION_MS,
}

/** Tope inferior de una duración explícita. Un `popupMs` de 0 —o el 200 de un JSON tocado a
 *  mano— haría parpadear el popup sin que diera tiempo a leerlo. */
export const DURACION_MINIMA_POPUP_MS = 1000

/** Acota cualquier duración pedida a [1 s, 60 s]. */
export function acotarDuracionPopup(ms: number): number {
  if (!Number.isFinite(ms)) return DURACION_POPUP_MS
  return Math.min(Math.max(ms, DURACION_MINIMA_POPUP_MS), DURACION_MAXIMA_POPUP_MS)
}

// Prioridad entre duración explícita, suelo de familia y timeout del emisor: docs/hyprland-modulos/notificaciones/README.md.
export function calcularDuracionPopup(
  notificacion: StoredNotification,
  duraciones: DuracionesPopup = DURACIONES_POPUP_PREDETERMINADAS,
): number {
  const explicita = notificacion.meta?.popupMs
  if (typeof explicita === "number" && explicita > 0) return acotarDuracionPopup(explicita)

  const tieneAcciones = obtenerAccionesVisibles(notificacion).length > 0
  const esDelSistema = notificacion.source === "system"
  if (!tieneAcciones && !esDelSistema) return acotarDuracionPopup(duraciones.normal)

  const duracionMinima = acotarDuracionPopup(
    tieneAcciones ? duraciones.conAcciones : duraciones.sistema,
  )
  const duracionSolicitada = notificacion.expireTimeout ?? 0
  const duracionBase = duracionSolicitada > 0 ? duracionSolicitada : duracionMinima

  return Math.min(
    Math.max(duracionBase, duracionMinima),
    DURACION_MAXIMA_POPUP_MS,
  )
}

// ── Cola de prioridad ─────────────────────────────────────────────────────────
export const PRIORIDAD_CRITICA = 3
const ESPERA_MAXIMA_COLA_MS = 30000

export function prioridadPopup(n: StoredNotification): number {
  if (n.urgency >= 2 || n.source === "alarm") return PRIORIDAD_CRITICA
  if (obtenerAccionesVisibles(n).length > 0) return 2
  return n.urgency <= 0 ? 0 : 1
}

/** Inserta por prioridad, conservando el orden de llegada dentro de cada una. */
export function insertarPorPrioridad(cola: StoredNotification[], n: StoredNotification): void {
  const prioridad = prioridadPopup(n)
  const indice = cola.findIndex((otra) => prioridadPopup(otra) < prioridad)
  if (indice < 0) cola.push(n)
  else cola.splice(indice, 0, n)
}

/** Un aviso normal que lleva demasiado en cola ya no aporta: sigue en el panel. */
export function esObsoletaEnCola(n: StoredNotification, ahora: number): boolean {
  return prioridadPopup(n) < PRIORIDAD_CRITICA && ahora - n.timestamp > ESPERA_MAXIMA_COLA_MS
}

export function sonIdenticas(a: StoredNotification, b: StoredNotification): boolean {
  return a.appName === b.appName && a.summary === b.summary && a.body === b.body
}

export function anulaEvento(nueva: StoredNotification, vieja: StoredNotification): boolean {
  return !!nueva.event && !!vieja.event
    && anulaA(nueva.event).includes(vieja.event)
}

/** Avisos con la misma clave comparten tarjeta. Un aviso del sistema se agrupa por su id; una app
 *  de conversación, por el título, que es el contacto o el grupo. */
export function claveAgrupacion(n: StoredNotification, esConversacion: boolean): string | null {
  if (n.event) return `evento:${n.event}`
  return esConversacion && n.summary ? `conversacion:${n.appName}|${n.summary}` : null
}

export function crearResumenReanudacion(id: number, cantidad: number): StoredNotification {
  return {
    ...crearResumenRafaga(id, cantidad),
    summary: "Avisos al volver de la suspensión",
    body: `Han llegado ${cantidad} notificaciones. Revísalas en el panel de notificaciones.`,
  }
}

export function crearResumenRafaga(id: number, cantidad: number): StoredNotification {
  return {
    id,
    appName: "GiGiShell",
    appIcon: "",
    summary: "Muchas notificaciones nuevas",
    body: `Han llegado ${cantidad} notificaciones. Revísalas en el panel de notificaciones.`,
    timestamp: Date.now(),
    read: false,
    urgency: 1,
    actions: [],
    meta: {
      lifetime: "timed",
      clearOnBoot: false,
      noHistory: true,
      muteAudio: true,
      dontShow: false,
      dedupKey: "gigishell-popup-burst-summary",
      conditions: [],
      matchedRules: [],
    },
  }
}
