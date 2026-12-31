// Cliente de la Web API de Spotify. Las credenciales y los tokens viven en autenticacion.ts.
import { execAsync } from "ags/process"
import { parsearDispositivoConnect, type DispositivoConnect } from "./dispositivoConnect"
import { getAccessToken } from "./autenticacion"

export { credencialesCambiaron, getAccessToken, hayCredenciales } from "./autenticacion"

/**
 * Biblioteca ("Me gusta"). `/me/tracks` y `/me/tracks/contains` están **deprecados** y
 * responden 403 `Forbidden` con un token válido y los scopes concedidos, sin mencionar
 * la deprecación. El reemplazo es `/me/library`, con las pistas como URIs
 * (`spotify:track:<id>`) en `uris`, no como ids.
 */
const LIBRARY = "https://api.spotify.com/v1/me/library"

/** `spotify:track:<id>` percent-encoded. Los ids son base62: solo hay que escapar los `:`. */
function trackUri(trackId: string): string {
  return `spotify%3Atrack%3A${trackId}`
}

/** `denied` (401/403) = ocultar el corazón hasta volver a vincular; `unavailable` (red/parseo) = solo en esta pista. */
export type LikeState = "liked" | "unliked" | "denied" | "unavailable"

/** Consulta si el track está en la biblioteca. Nunca lanza. */
export async function isLiked(trackId: string): Promise<LikeState> {
  const token = await getAccessToken()
  if (!token) return "unavailable"
  try {
    const out = await execAsync(["curl", "-s", "--max-time", "10", "-w", "\n%{http_code}",
      `${LIBRARY}/contains?uris=${trackUri(trackId)}`,
      "-H", `Authorization: Bearer ${token}`,
    ])
    const { body, code } = splitHttpCode(out)
    if (code === 401 || code === 403) return "denied"
    if (code !== 200) return "unavailable"
    const json = JSON.parse(body)
    return Array.isArray(json) && json[0] === true ? "liked" : "unliked"
  } catch (e) { return "unavailable" }
}

/** Guarda (PUT) o quita (DELETE) el track de la biblioteca. true si tuvo éxito. */
export async function setLiked(trackId: string, liked: boolean): Promise<boolean> {
  const token = await getAccessToken()
  if (!token) return false
  try {
    const out = await execAsync(["curl", "-s", "--max-time", "10", "-o", "/dev/null", "-w", "%{http_code}",
      "-X", liked ? "PUT" : "DELETE",
      `${LIBRARY}?uris=${trackUri(trackId)}`,
      "-H", `Authorization: Bearer ${token}`,
      "-H", "Content-Length: 0",
    ])
    const code = parseInt(out.trim(), 10)
    return code >= 200 && code < 300
  } catch (e) { return false }
}

/** Separa el cuerpo del `%{http_code}` que curl añade al final con -w. */
function splitHttpCode(out: string): { body: string; code: number } {
  const at = out.lastIndexOf("\n")
  if (at < 0) return { body: "", code: parseInt(out.trim(), 10) || 0 }
  return { body: out.slice(0, at), code: parseInt(out.slice(at + 1).trim(), 10) || 0 }
}

/**
 * Dispositivo de Spotify Connect que está sonando AHORA (`GET /me/player`, scope
 * `user-read-playback-state`, que `scripts/spotify-auth.sh` ya pide). `null` si no hay
 * nada activo (204), si faltan credenciales o si la API falla: quien lo usa cae a «Este
 * PC», que es lo único que dice el MPRIS local. Nunca lanza.
 */
export async function leerDispositivoActivo(): Promise<DispositivoConnect | null> {
  const token = await getAccessToken()
  if (!token) return null
  try {
    const out = await execAsync(["curl", "-s", "-m", "5", "-w", "\n%{http_code}",
      "https://api.spotify.com/v1/me/player",
      "-H", `Authorization: Bearer ${token}`,
    ])
    const { body, code } = splitHttpCode(out)
    return code === 200 ? parsearDispositivoConnect(body) : null
  } catch (e) { return null }
}
