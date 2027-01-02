import type { NotifMeta } from "../rules/types.ts"

export interface StoredNotification {
  id: number
  appName: string
  /** Nombre con el que llegó, solo si una regla lo reescribió: es con el que casan las reglas. */
  appOriginal?: string
  appIcon: string
  summary: string
  body: string
  timestamp: number
  read: boolean
  urgency: number
  actions: { id: string; label: string }[]
  /** `expire_timeout` del spec, en ms (0 = no expira). */
  expireTimeout?: number
  image?: string
  /** Hint `x-gigishell-source`, consumido por el motor de reglas. */
  source?: string
  /** Hint `x-gigishell-event`: la identidad del aviso del sistema (`kernel.oom`, …). Se guarda
   *  además de casarse porque la pestaña Sistema de Ajustes enseña la última vez que llegó
   *  cada aviso, y eso se saca del historial ya almacenado. */
  event?: string
  /** Hint `x-gigishell-archivo`: el archivo que señala el aviso (una captura, una grabación).
   *  Da la acción local «Abrir ubicación» (`procesamiento/ubicacionArchivo.ts`). */
  archivo?: string
  meta: NotifMeta
}

export interface AppSettings {
  color?: string
}
