// Transporte y contratos crudos de los proveedores externos de ubicación.
import { ejecutar } from "../../utilidades/ejecutar"

export interface UbicacionIpApi {
  city?: string
  country_name?: string
  latitude?: number
  longitude?: number
  timezone?: string
}

export interface CiudadApi {
  name: string
  admin1?: string
  country?: string
  latitude: number
  longitude: number
  timezone?: string
}

function objeto(valor: unknown): Record<string, unknown> | null {
  return valor !== null && typeof valor === "object" && !Array.isArray(valor)
    ? valor as Record<string, unknown>
    : null
}

/** Consulta ipapi.co y devuelve solo campos del contrato que la capa de servicio puede usar. */
export async function consultarIpApi(): Promise<UbicacionIpApi | null> {
  try {
    const raw = await ejecutar(["curl", "-fsS", "--max-time", "6", "https://ipapi.co/json/"])
    const j = objeto(JSON.parse(raw || "{}"))
    if (!j) return null
    return {
      city: typeof j.city === "string" ? j.city : undefined,
      country_name: typeof j.country_name === "string" ? j.country_name : undefined,
      latitude: typeof j.latitude === "number" ? j.latitude : undefined,
      longitude: typeof j.longitude === "number" ? j.longitude : undefined,
      timezone: typeof j.timezone === "string" ? j.timezone : undefined,
    }
  } catch { return null }
}

/** Busca ciudades en Open-Meteo. `encodeURIComponent` mantiene seguros nombres con apóstrofos. */
export async function buscarOpenMeteo(query: string): Promise<CiudadApi[]> {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=6&language=es&format=json`
  try {
    const raw = await ejecutar(["curl", "-fsS", "--max-time", "6", url])
    const resultados = objeto(JSON.parse(raw || "{}"))?.results
    if (!Array.isArray(resultados)) return []
    return resultados.flatMap((valor): CiudadApi[] => {
      const r = objeto(valor)
      if (!r || typeof r.name !== "string" || typeof r.latitude !== "number" || typeof r.longitude !== "number") return []
      return [{
        name: r.name,
        admin1: typeof r.admin1 === "string" ? r.admin1 : undefined,
        country: typeof r.country === "string" ? r.country : undefined,
        latitude: r.latitude,
        longitude: r.longitude,
        timezone: typeof r.timezone === "string" ? r.timezone : undefined,
      }]
    })
  } catch { return [] }
}
