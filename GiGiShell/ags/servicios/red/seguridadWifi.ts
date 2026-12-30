// Bits de `NM80211ApSecurityFlags` (los de `wpaFlags`/`rsnFlags` de un AP).
const CLAVE_PSK = 0x100
const CLAVE_802_1X = 0x200
const CLAVE_SAE = 0x400
const CLAVE_OWE = 0x800 | 0x1000
const CLAVE_SUITE_B = 0x2000
const PRIVACIDAD = 0x1

/** Capacidades que deciden qué ruta de conexión puede usar el punto de acceso. */
export function autenticacionWifi(flags = 0, wpaFlags = 0, rsnFlags = 0) {
  const metodos = wpaFlags | rsnFlags
  const admiteEap = (metodos & (CLAVE_802_1X | CLAVE_SUITE_B)) !== 0
  const clavePersonal = (metodos & (CLAVE_PSK | CLAVE_SAE)) !== 0
  const usaWep = (flags & PRIVACIDAD) !== 0
    && (metodos & (CLAVE_PSK | CLAVE_SAE | CLAVE_802_1X | CLAVE_SUITE_B | CLAVE_OWE)) === 0
  return { admiteEap, admiteCredencial: clavePersonal || usaWep }
}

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
