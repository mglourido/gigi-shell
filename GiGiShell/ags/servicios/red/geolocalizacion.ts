import { ejecutar } from "../../utilidades/ejecutar"
import type { LocationData } from "../almacenamiento/preferenciasFecha"

export async function consultarUbicacionPorIp(): Promise<LocationData | null> {
  try {
    const raw = await ejecutar(["curl", "-fsS", "--max-time", "6", "https://ipapi.co/json/"])
    const j = JSON.parse(raw || "{}")
    if (!j || (!j.city && !j.timezone)) return null
    return {
      name: [j.city, j.country_name].filter(Boolean).join(", "),
      latitude: typeof j.latitude === "number" ? j.latitude : null,
      longitude: typeof j.longitude === "number" ? j.longitude : null,
      timezone: typeof j.timezone === "string" ? j.timezone : "",
    }
  } catch { return null }
}

export interface CityResult { name: string; latitude: number; longitude: number; timezone: string }
export async function buscarCiudad(query: string): Promise<CityResult[]> {
  const q = query.trim()
  if (!q) return []
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=es&format=json`
  try {
    // Sin shell: `encodeURIComponent` deja pasar el apóstrofo («L'Aquila»).
    const raw = await ejecutar(["curl", "-fsS", "--max-time", "6", url])
    const j = JSON.parse(raw || "{}")
    return (j.results ?? []).map((r: any) => ({
      name: [r.name, r.admin1, r.country].filter(Boolean).join(", "),
      latitude: r.latitude, longitude: r.longitude,
      timezone: r.timezone ?? "",
    }))
  } catch (_) { return [] }
}
