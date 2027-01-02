import type { LocationData } from "../almacenamiento/preferenciasFecha"
import { buscarOpenMeteo, consultarIpApi, type CiudadApi, type UbicacionIpApi } from "./geolocalizacionProveedores"

export async function consultarUbicacionPorIp(): Promise<LocationData | null> {
  const j: UbicacionIpApi | null = await consultarIpApi()
  if (!j || (!j.city && !j.timezone)) return null
  return {
    name: [j.city, j.country_name].filter(Boolean).join(", "),
    latitude: typeof j.latitude === "number" ? j.latitude : null,
    longitude: typeof j.longitude === "number" ? j.longitude : null,
    timezone: typeof j.timezone === "string" ? j.timezone : "",
  }
}

export interface CityResult { name: string; latitude: number; longitude: number; timezone: string }
export async function buscarCiudad(query: string): Promise<CityResult[]> {
  const q = query.trim()
  if (!q) return []
  const resultados: CiudadApi[] = await buscarOpenMeteo(q)
  return resultados.map((r) => ({
    name: [r.name, r.admin1, r.country].filter(Boolean).join(", "),
    latitude: r.latitude, longitude: r.longitude,
    timezone: r.timezone ?? "",
  }))
}
