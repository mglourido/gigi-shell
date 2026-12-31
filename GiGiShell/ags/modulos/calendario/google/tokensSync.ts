import { cargarJsonCrudo, saveJsonAsync } from "../../../servicios/almacenamiento/json.ts"
import { RUTA_SYNC } from "../persistencia/repositorio.ts"

const ETIQUETA = "google-calendar sync"

export function leerSyncTokens(): Record<string, string> {
  const crudo = cargarJsonCrudo(RUTA_SYNC, ETIQUETA)
  if (crudo === null || typeof crudo !== "object" || Array.isArray(crudo)) return {}
  return Object.fromEntries(Object.entries(crudo).filter(([, token]) => typeof token === "string" && token !== ""))
}

export function guardarSyncTokens(tokens: Record<string, string>): Promise<boolean> {
  return new Promise((resolver) => saveJsonAsync(RUTA_SYNC, tokens, ETIQUETA, undefined, resolver))
}
