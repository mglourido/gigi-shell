// Lógica pura de la lista de redes del menú Wi-Fi de Quick Settings (tiene test).

export interface PuntoAccesoLista {
  ssid: string | null
  strength: number
}

/** Una fila por SSID, la conectada primero y el resto por intensidad.
 *
 * Una misma red suele anunciarse con varios puntos de acceso (bandas 2,4/5 GHz,
 * repetidores, malla). Antes, entre dos AP de la red conectada el orden era
 * arbitrario —el comparador devolvía −1 para los dos—, así que la fila podía
 * quedarse con un BSSID débil o lejano y pintar sin barras una red a la que sí
 * se está conectado. Ahora gana el AP ACTIVO y, si no está en la lista, el más
 * fuerte. */
export function puntosAccesoVisibles<T extends PuntoAccesoLista>(
  puntos: T[],
  ssidConectado: string,
  activo: T | null,
  busqueda: string,
): T[] {
  const consulta = busqueda.trim().toLowerCase()
  const vistos = new Set<string>()
  return puntos
    .filter((ap) => ap.ssid && (!consulta || ap.ssid.toLowerCase().includes(consulta)))
    .sort((a, b) => {
      const aConectada = ssidConectado !== "" && a.ssid === ssidConectado
      const bConectada = ssidConectado !== "" && b.ssid === ssidConectado
      if (aConectada !== bConectada) return aConectada ? -1 : 1
      if (a === activo) return -1
      if (b === activo) return 1
      return (b.strength ?? 0) - (a.strength ?? 0)
    })
    .filter((ap) => {
      if (vistos.has(ap.ssid as string)) return false
      vistos.add(ap.ssid as string)
      return true
    })
}

// Bits de `NM80211ApSecurityFlags` (los de `wpaFlags`/`rsnFlags` de un AP).
const CLAVE_PSK = 0x100
const CLAVE_802_1X = 0x200
const CLAVE_SAE = 0x400
const CLAVE_OWE = 0x800 | 0x1000
const CLAVE_SUITE_B = 0x2000

/** Nombre corto de la seguridad de un AP. «Abierta» solo si de verdad no cifra: el portal cautivo
 * no se deduce de los flags (solo lo sabe NetworkManager de la red ya conectada), así que no se
 * anuncia aquí. */
export function tipoSeguridad(flags: number, wpaFlags: number, rsnFlags: number): string {
  if (!(wpaFlags > 0) && !(rsnFlags > 0)) return flags > 0 ? "WEP" : "Abierta"
  const sinClave = ((wpaFlags | rsnFlags) & (CLAVE_PSK | CLAVE_SAE)) === 0
  const empresarial = ((wpaFlags | rsnFlags) & (CLAVE_802_1X | CLAVE_SUITE_B)) !== 0
  if (sinClave && !empresarial && (rsnFlags & CLAVE_OWE)) return "Abierta (OWE)"
  let base: string
  if (rsnFlags & CLAVE_SAE) base = rsnFlags & CLAVE_PSK ? "WPA2/WPA3" : "WPA3"
  else if (rsnFlags > 0 && wpaFlags > 0) base = "WPA/WPA2"
  else base = rsnFlags > 0 ? "WPA2" : "WPA"
  return sinClave && empresarial ? `${base} Empresarial` : base
}

export function bandaWifi(mhz: number): string {
  if (mhz >= 5900) return "6 GHz"
  if (mhz >= 4900) return "5 GHz"
  return mhz > 0 ? "2,4 GHz" : "—"
}

/** Canal IEEE 802.11 de una frecuencia en MHz, o `null` si no cae en una banda conocida. */
export function canalWifi(mhz: number): number | null {
  if (mhz === 2484) return 14
  if (mhz >= 2412 && mhz <= 2472) return (mhz - 2407) / 5
  if (mhz >= 5160 && mhz < 5900) return (mhz - 5000) / 5
  if (mhz >= 5955 && mhz <= 7115) return (mhz - 5950) / 5
  return null
}

/** `maxBitrate` de NetworkManager viene en kbit/s. */
export function velocidadMaxima(kbps: number): string {
  return kbps > 0 ? `${Math.round(kbps / 1000)} Mbps` : "—"
}
