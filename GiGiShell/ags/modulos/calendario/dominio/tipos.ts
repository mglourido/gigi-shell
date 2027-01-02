// Modelo de dominio del calendario. Sin dependencias de GTK: se puede probar con `node --test`.
//
// Las fechas se representan como cadenas `YYYY-MM-DD` en hora local. Las operaciones viven en
// `fechas.ts` y usan `Date.UTC` para evitar cambios de zona horaria y horario de verano.
//
// `fin` es inclusivo: un evento del 21 al 23 ocupa tres días. La conversión al fin exclusivo de
// Google Calendar queda en `google/`.

export const COLORES_EVENTO = ["purple", "teal", "red", "amber", "blue", "pink"] as const
export type ColorEvento = (typeof COLORES_EVENTO)[number]

/**
 * Clase CSS que pinta un color de evento.
 *
 * Las clases se generan desde `$colores-evento` en `estilos/_colores.scss`. Al añadir un color,
 * actualiza ambas listas y recompila `out.css`.
 */
export function claseColor(color: ColorEvento): string {
  return `cal-ev-${color}`
}

export const COLOR_POR_DEFECTO: ColorEvento = "purple"

/** Origen del evento. Determina quién manda al sincronizar y si se puede editar. */
export type OrigenEvento = "local" | "google"

/** Permiso EFECTIVO sobre el evento, ya resuelto desde el `accessRole` del calendario remoto. */
export type PermisoEvento = "lectura" | "escritura"

/** Identificador del calendario local. Los remotos usan el id que da Google. */
export const CALENDARIO_LOCAL = "local"

/**
 * Un extremo del evento.
 *
 * - `todoElDia` → `hora` ausente.
 * - con hora → `hora` es `"HH:MM"` en la zona `zonaHoraria` (IANA; ausente = zona local del equipo).
 *
 * La zona se guarda pero el dominio NO la usa para colocar el evento en la rejilla: un evento creado
 * aquí se ve donde lo creaste. Convertir zonas es trabajo del mapeo de Google.
 */
export interface MomentoEvento {
  /** `YYYY-MM-DD`. */
  fecha: string
  /** `HH:MM` en 24 h. Ausente si el evento es de día completo. */
  hora?: string
  /** Zona IANA, p. ej. `Europe/Madrid`. Ausente = zona local. */
  zonaHoraria?: string
}

/** Metadatos de sincronización. Solo tienen sentido con `origen: "google"`. */
export interface SincronizacionEvento {
  /** Versión remota (`etag`): las ediciones y borrados se suben condicionados a ella. */
  etag?: string
  /** Última modificación remota, RFC 3339. */
  actualizadoEn?: string
  /** Mutación local aún no enviada. Su presencia es lo que alimenta la cola offline. */
  pendiente?: "crear" | "editar" | "eliminar"
}

export interface EventoCalendario {
  /** Id interno estable. Nunca es el id remoto: un evento puede existir antes de subirse. */
  id: string
  titulo: string
  descripcion?: string
  ubicacion?: string
  inicio: MomentoEvento
  /** Inclusivo: el último día que ocupa el evento. */
  fin: MomentoEvento
  todoElDia: boolean
  color: ColorEvento
  origen: OrigenEvento
  /** `CALENDARIO_LOCAL` o el id del calendario de Google. */
  calendarioId: string
  /** Id del evento en el calendario remoto, cuando existe allí. */
  remotoId?: string
  permiso: PermisoEvento
  /**
   * Recordatorio: minutos antes del inicio (en día completo, antes de las 00:00 del primer día, como
   * Google). Ausente = no avisa. Cálculo y opciones en `avisos.ts`.
   */
  aviso?: number
  sincronizacion?: SincronizacionEvento
}

/** Lo que el formulario produce antes de tener id y metadatos: lo que el usuario realmente escribe. */
export type BorradorEvento = Omit<
  EventoCalendario,
  "id" | "origen" | "permiso" | "remotoId" | "sincronizacion"
> & {
  origen?: OrigenEvento
  permiso?: PermisoEvento
}

/** Preferencias visibles del panel. Se persisten junto a los eventos. */
export interface ConfiguracionCalendario {
  /** Calendarios de Google cuyos eventos se muestran. Vacío = ninguno todavía. */
  calendariosVisibles: string[]
}

export function configuracionPorDefecto(): ConfiguracionCalendario {
  return { calendariosVisibles: [] }
}

/** ¿Se puede editar o borrar este evento? Los de solo lectura se muestran, pero sin controles. */
export function esEditable(evento: EventoCalendario): boolean {
  return evento.permiso === "escritura"
}
