import GLib from "gi://GLib"
import { execAsync } from "ags/process"
import { curlSecreto } from "../../utilidades/curlSecreto.ts"
import { rutaConfig, rutaRuntime } from "../almacenamiento/rutas.ts"
import { tokenExpired } from "./parse"

interface Creds { client_id: string; client_secret: string; refresh_token: string }
interface TokenCache { access_token: string; expires_at: number }

const TOKEN_CACHE = rutaRuntime("ags/spotify-token.json")
// Credenciales de larga duración en texto plano. Fichero personal (chmod 600),
// fuera de git. Formato: { client_id, client_secret, refresh_token }. Las crea
// `scripts/spotify-auth.sh`, lanzado desde Ajustes (`vinculacion.ts`) o a mano.
export const CREDS_FILE = rutaConfig("spotify-creds.json")

let credsCache: Creds | null | undefined
let enVuelo: Promise<string | null> | null = null
let versionCredenciales = 0

export function versionCuentaSpotify(): number {
  credencialesActuales()
  return versionCredenciales
}

function leerCredenciales(): Creds | null {
  try {
    const [ok, contents] = GLib.file_get_contents(CREDS_FILE)
    if (!ok) return null
    const json = JSON.parse(new TextDecoder().decode(contents))
    if (typeof json?.client_id === "string" && json.client_id
      && typeof json.client_secret === "string" && json.client_secret
      && typeof json.refresh_token === "string" && json.refresh_token) return json
  } catch { /* sin credenciales */ }
  return null
}

function credencialesActuales(): Creds | null {
  if (!credsCache) releerCredenciales()
  return credsCache ?? null
}

export function hayCredenciales(): boolean {
  return credencialesActuales() !== null
}

export function credencialesCambiaron(): void {
  versionCredenciales++
  credsCache = undefined
  enVuelo = null
  try { GLib.unlink(TOKEN_CACHE) } catch { /* sin caché */ }
}

export function releerCredenciales(): boolean {
  const antes = credsCache
  const actuales = leerCredenciales()
  if (antes !== undefined && (antes?.client_id !== actuales?.client_id
    || antes?.client_secret !== actuales?.client_secret
    || antes?.refresh_token !== actuales?.refresh_token)) {
    credencialesCambiaron()
  }
  if (credsCache === undefined) credsCache = actuales
  return actuales !== null
}

function readTokenCache(): TokenCache | null {
  try {
    const [ok, contents] = GLib.file_get_contents(TOKEN_CACHE)
    if (ok) {
      const token = JSON.parse(new TextDecoder().decode(contents))
      if (typeof token?.access_token === "string" && token.access_token
        && Number.isFinite(token.expires_at)) return token
    }
  } catch (e) { /* sin caché */ }
  return null
}

function writeTokenCache(t: TokenCache) {
  try {
    const dir = GLib.path_get_dirname(TOKEN_CACHE)
    if (!GLib.file_test(dir, GLib.FileTest.EXISTS)) GLib.mkdir_with_parents(dir, 0o700)
    GLib.file_set_contents(TOKEN_CACHE, JSON.stringify(t))
    execAsync(["chmod", "600", TOKEN_CACHE]).catch(() => { })
  } catch (e) { /* best-effort */ }
}

/** Comparte una renovación entre las consultas simultáneas de la misma cuenta. */
export function getAccessToken(tokenRechazado?: string): Promise<string | null> {
  const creds = credencialesActuales()
  if (!creds) return Promise.resolve(null)
  const cached = readTokenCache()
  if (cached && cached.access_token !== tokenRechazado && !tokenExpired(cached.expires_at)) {
    return Promise.resolve(cached.access_token)
  }
  if (enVuelo) return enVuelo

  const solicitud = refrescar(creds).finally(() => {
    if (enVuelo === solicitud) enVuelo = null
  })
  enVuelo = solicitud
  return solicitud
}

async function refrescar(creds: Creds): Promise<string | null> {
  try {
    const out = await curlSecreto(["-s", "--max-time", "20", "-X", "POST",
      "https://accounts.spotify.com/api/token",
      "-H", "Content-Type: application/x-www-form-urlencoded",
      "-d", "grant_type=refresh_token",
      "-d", `client_id=${creds.client_id}`,
    ], [`refresh_token=${creds.refresh_token}`, `client_secret=${creds.client_secret}`])
    const json = JSON.parse(out)
    if (credsCache !== creds || typeof json?.access_token !== "string" || !json.access_token) return null
    const cache: TokenCache = {
      access_token: json.access_token,
      expires_at: Math.floor(Date.now() / 1000)
        + (Number.isFinite(json.expires_in) && json.expires_in > 0 ? json.expires_in : 3600),
    }
    writeTokenCache(cache)
    return cache.access_token
  } catch (e) { return null }
}
