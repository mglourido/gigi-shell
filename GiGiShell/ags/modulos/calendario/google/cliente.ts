// Cliente HTTP de la API de Google Calendar. Pasa por el adaptador `curlSecreto`, así sigue siendo
// asíncrono y los tokens no quedan visibles en la lista de procesos.
//
import { curlSecreto } from "../../../utilidades/curlSecreto.ts"
import { invalidarToken, obtenerAccessToken } from "./autenticacion.ts"

const BASE = "https://www.googleapis.com/calendar/v3"

export interface RespuestaApi<T> {
  ok: boolean
  estado: number
  datos: T | null
  respuestaInvalida?: boolean
  /** `true` cuando Google invalida el `syncToken` (410) y toca reconstruir la caché. */
  syncTokenCaducado: boolean
}

/** Separa el cuerpo del `%{http_code}` que `curl` añade al final con `-w`. */
function separarEstado(salida: string): { cuerpo: string; estado: number } {
  const corte = salida.lastIndexOf("\n")
  if (corte < 0) return { cuerpo: salida, estado: 0 }
  return { cuerpo: salida.slice(0, corte), estado: Number(salida.slice(corte + 1).trim()) || 0 }
}

async function peticion<T>(
  metodo: string,
  ruta: string,
  parametros: Record<string, string | undefined>,
  cuerpo: unknown | null,
  siCoincide?: string,
  reintento = false,
): Promise<RespuestaApi<T>> {
  const token = await obtenerAccessToken()
  if (token === null) return { ok: false, estado: 401, datos: null, syncTokenCaducado: false }

  const query = Object.entries(parametros)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v!)}`)
    .join("&")

  const argumentos = [
    "-s", "--max-time", "30",
    "-w", "\n%{http_code}",
    "-X", metodo,
    "-H", "Content-Type: application/json",
  ]
  // Con `If-Match`, Google rechaza (412) la escritura si el evento ya no está en esa versión.
  if (siCoincide) argumentos.push("-H", `If-Match: ${siCoincide}`)
  if (cuerpo !== null) argumentos.push("-d", JSON.stringify(cuerpo))
  argumentos.push(`${BASE}${ruta}${query ? `?${query}` : ""}`)

  let salida: string
  try {
    salida = await curlSecreto(argumentos, [], [`Authorization: Bearer ${token}`])
  } catch (e) {
    // Sin red no hay estado HTTP: se devuelve 0, que quien llama distingue de un rechazo del
    // servidor. Un fallo de red nunca debe interpretarse como «el evento ya no existe».
    console.warn("[google-calendar] petición fallida (¿sin conexión?)")
    return { ok: false, estado: 0, datos: null, syncTokenCaducado: false }
  }

  const { cuerpo: texto, estado } = separarEstado(salida)

  // 401: el token cacheado ya no vale. Se descarta y se reintenta UNA vez; el segundo 401 es un
  // problema de credenciales, y reintentar en bucle solo consigue que Google nos limite.
  if (estado === 401 && !reintento) {
    invalidarToken()
    return peticion<T>(metodo, ruta, parametros, cuerpo, siCoincide, true)
  }

  if (estado === 410) {
    return { ok: false, estado, datos: null, syncTokenCaducado: true }
  }

  if (estado < 200 || estado >= 300) {
    console.warn(`[google-calendar] ${metodo} → HTTP ${estado}`)
    return { ok: false, estado, datos: null, syncTokenCaducado: false }
  }

  if (texto.trim() === "") return { ok: true, estado, datos: null, syncTokenCaducado: false }
  try {
    return { ok: true, estado, datos: JSON.parse(texto) as T, syncTokenCaducado: false }
  } catch (e) {
    return respuestaInvalida(estado)
  }
}

export interface PaginaEventos {
  items?: unknown[]
  nextPageToken?: string
  nextSyncToken?: string
}

function respuestaInvalida<T>(estado: number): RespuestaApi<T> {
  console.warn("[google-calendar] formato de respuesta inesperado")
  return { ok: false, estado, datos: null, respuestaInvalida: true, syncTokenCaducado: false }
}

async function validarRespuesta<T>(pendiente: Promise<RespuestaApi<T>>, valida: (datos: T) => boolean) {
  const respuesta = await pendiente
  if (!respuesta.ok) return respuesta
  return respuesta.datos !== null && valida(respuesta.datos) ? respuesta : respuestaInvalida<T>(respuesta.estado)
}

function paginaValida(datos: PaginaEventos, tipo: string): boolean {
  return typeof datos === "object" && !Array.isArray(datos)
    && (Array.isArray(datos.items)
      || (datos.items === undefined && (datos as { kind?: unknown }).kind === tipo))
    && (datos.nextPageToken === undefined || typeof datos.nextPageToken === "string")
    && (datos.nextSyncToken === undefined || typeof datos.nextSyncToken === "string")
}

function eventoValido(datos: Record<string, unknown>): boolean {
  return typeof datos.id === "string" && datos.id.length > 0
}

export function listarCalendarios() {
  return validarRespuesta(
    peticion<PaginaEventos>("GET", "/users/me/calendarList", { minAccessRole: "reader" }, null),
    (datos) => paginaValida(datos, "calendar#calendarList"),
  )
}

/**
 * Una página de eventos.
 *
 * Con `syncToken` la petición es **incremental** y Google prohíbe combinarlo con filtros de tiempo,
 * así que `timeMin` solo se manda en la primera sincronización. `showDeleted` es obligatorio en la
 * incremental: es como llegan los borrados (`status: "cancelled"`), y sin él un evento borrado en
 * el móvil se quedaría aquí para siempre.
 */
export function listarEventos(
  calendarioId: string,
  opciones: { syncToken?: string; pageToken?: string; timeMin?: string },
) {
  const incremental = opciones.syncToken !== undefined && opciones.syncToken !== ""
  return validarRespuesta(peticion<PaginaEventos>("GET", `/calendars/${encodeURIComponent(calendarioId)}/events`, {
    maxResults: "250",
    singleEvents: "true", // las series llegan ya expandidas en instancias: esta versión no edita recurrencias
    showDeleted: "true",
    syncToken: opciones.syncToken,
    pageToken: opciones.pageToken,
    timeMin: incremental ? undefined : opciones.timeMin,
    orderBy: incremental ? undefined : "startTime",
  }, null), (datos) => paginaValida(datos, "calendar#events")
    // Google devuelve un cursor de página o, en la última, el cursor de sincronización.
    && Boolean(datos.nextPageToken || datos.nextSyncToken))
}

export function crearEventoRemoto(calendarioId: string, cuerpo: Record<string, unknown>) {
  return validarRespuesta(peticion<Record<string, unknown>>(
    "POST",
    `/calendars/${encodeURIComponent(calendarioId)}/events`,
    {},
    cuerpo,
  ), eventoValido)
}

function rutaEvento(calendarioId: string, eventoId: string): string {
  return `/calendars/${encodeURIComponent(calendarioId)}/events/${encodeURIComponent(eventoId)}`
}

export function obtenerEventoRemoto(calendarioId: string, eventoId: string) {
  return validarRespuesta(peticion<Record<string, unknown>>("GET", rutaEvento(calendarioId, eventoId), {}, null),
    (datos) => datos.id === eventoId)
}

export function actualizarEventoRemoto(
  calendarioId: string,
  eventoId: string,
  cuerpo: Record<string, unknown>,
  etag: string,
) {
  return validarRespuesta(peticion<Record<string, unknown>>("PATCH", rutaEvento(calendarioId, eventoId), {}, cuerpo, etag),
    (datos) => datos.id === eventoId)
}

export function eliminarEventoRemoto(calendarioId: string, eventoId: string, etag?: string) {
  return peticion<null>("DELETE", rutaEvento(calendarioId, eventoId), {}, null, etag)
}
