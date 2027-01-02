// Cliente de la Web API de Spotify. Las credenciales y los tokens viven en autenticacion.ts.
import { curlSecreto } from "../../utilidades/curlSecreto.ts"
import { parsearDispositivoConnect, type DispositivoConnect } from "./dispositivoConnect"
import { getAccessToken, versionCuentaSpotify } from "./autenticacion"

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

async function consultar(argumentos: string[]): Promise<{ body: string; code: number }> {
  const cuenta = versionCuentaSpotify()
  const sinRespuesta = { body: "", code: 0 }
  const token = await getAccessToken()
  if (!token || cuenta !== versionCuentaSpotify()) return sinRespuesta

  const enviar = async (accessToken: string) => splitHttpCode(await curlSecreto(
    [...argumentos, "-w", "\n%{http_code}"], [], [`Authorization: Bearer ${accessToken}`],
  ))
  const respuesta = await enviar(token)
  if (cuenta !== versionCuentaSpotify()) return sinRespuesta
  if (respuesta.code !== 401) return respuesta

  const renovado = await getAccessToken(token)
  if (!renovado || renovado === token || cuenta !== versionCuentaSpotify()) return sinRespuesta
  const reintento = await enviar(renovado)
  return cuenta === versionCuentaSpotify() ? reintento : sinRespuesta
}

/** Consulta si el track está en la biblioteca. Nunca lanza. */
export async function isLiked(trackId: string): Promise<LikeState> {
  try {
    const { body, code } = await consultar(["-s", "--max-time", "10",
      `${LIBRARY}/contains?uris=${trackUri(trackId)}`,
    ])
    if (code === 401 || code === 403) return "denied"
    if (code !== 200) return "unavailable"
    const json = JSON.parse(body)
    if (!Array.isArray(json) || typeof json[0] !== "boolean") return "unavailable"
    return json[0] ? "liked" : "unliked"
  } catch (e) { return "unavailable" }
}

/** Guarda (PUT) o quita (DELETE) el track de la biblioteca. true si tuvo éxito. */
export async function setLiked(trackId: string, liked: boolean): Promise<boolean> {
  try {
    const { code } = await consultar(["-s", "--max-time", "10", "-o", "/dev/null",
      "-X", liked ? "PUT" : "DELETE",
      `${LIBRARY}?uris=${trackUri(trackId)}`,
      "-H", "Content-Length: 0",
    ])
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
  try {
    const { body, code } = await consultar(["-s", "-m", "5",
      "https://api.spotify.com/v1/me/player",
    ])
    return code === 200 ? parsearDispositivoConnect(body) : null
  } catch (e) { return null }
}
