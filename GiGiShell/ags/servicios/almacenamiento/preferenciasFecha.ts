import GLib from "gi://GLib"
import { leerObjetoOApartar } from "../../utilidades/apartarRoto"
import { rutaConfig } from "./json.ts"

// Contrato de gigishell/env.lua para el idioma de la sesión.
const DATA_PATH = rutaConfig("datetime.json")

export type LocationSource = "auto" | "manual"

export interface LocationData {
  name: string        // "Madrid, España" o "" si desconocida
  latitude: number | null
  longitude: number | null
  timezone: string    // "Europe/Madrid" o "" si no se pudo resolver
}

// Preferencias de ubicación (persistidas por GiGiShell, no por el sistema).
export interface LocationPrefs {
  autoTimezone: boolean
  locationAllowed: boolean   // fallback local cuando GeoClue no existe
  source: LocationSource
  location: LocationData
  // LANG/LC_ALL elegidos por el usuario. Cadena vacía = nunca se ha tocado el
  // ajuste, y entonces gigishell/env.lua NO emite ningún hl.env: pisar el LANG de
  // la sesión con un valor de fábrica sería cambiar el idioma sin que nadie lo
  // pida. Lo lee el config de Hyprland (ver applyLocale).
  locale: string
}

const DEFAULT_PREFS: LocationPrefs = {
  autoTimezone: false,
  locationAllowed: true,
  source: "auto",
  location: { name: "", latitude: null, longitude: null, timezone: "" },
  locale: "",
}

const objeto = (valor: unknown): Record<string, unknown> =>
  valor && typeof valor === "object" && !Array.isArray(valor) ? valor as Record<string, unknown> : {}

export function readPrefs(): LocationPrefs {
  try {
    const raw = leerObjetoOApartar(DATA_PATH) ?? {}
    const loc = objeto(raw.location)
    return {
      autoTimezone: typeof raw.autoTimezone === "boolean" ? raw.autoTimezone : DEFAULT_PREFS.autoTimezone,
      locationAllowed: typeof raw.locationAllowed === "boolean" ? raw.locationAllowed : DEFAULT_PREFS.locationAllowed,
      source: raw.source === "manual" ? "manual" : "auto",
      locale: typeof raw.locale === "string" ? raw.locale.trim() : DEFAULT_PREFS.locale,
      location: {
        name: typeof loc.name === "string" ? loc.name : "",
        latitude: typeof loc.latitude === "number" ? loc.latitude : null,
        longitude: typeof loc.longitude === "number" ? loc.longitude : null,
        timezone: typeof loc.timezone === "string" ? loc.timezone : "",
      },
    }
  } catch (_) { return { ...DEFAULT_PREFS, location: { ...DEFAULT_PREFS.location } } }
}

export function writePrefs(next: LocationPrefs) {
  try {
    const disco = leerObjetoOApartar(DATA_PATH)
    if (!disco) return
    GLib.mkdir_with_parents(GLib.path_get_dirname(DATA_PATH), 0o755)
    GLib.file_set_contents(DATA_PATH, JSON.stringify({ ...disco, ...next, location: { ...objeto(disco.location), ...next.location } }, null, 2))
  } catch (e) { console.error("[datetime] no se pudo guardar:", e) }
}
