/** Dispositivo activo según `GET /me/player` (solo lo que se usa). */
export interface DispositivoConnect {
  nombre: string
  tipo: string
}

/**
 * Cuerpo de `GET /me/player` → dispositivo activo. `null` si no hay reproducción
 * (204, cuerpo vacío) o si no se entiende: mejor «Este PC» que un nombre inventado.
 */
export function parsearDispositivoConnect(cuerpo: string): DispositivoConnect | null {
  if (!cuerpo.trim()) return null
  try {
    const d = JSON.parse(cuerpo)?.device
    if (!d || typeof d.name !== "string") return null
    return { nombre: d.name, tipo: typeof d.type === "string" ? d.type : "" }
  } catch (_) {
    return null
  }
}
