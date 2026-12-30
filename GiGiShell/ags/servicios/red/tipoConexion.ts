export type TipoRed = "wired" | "wifi" | "none"

export function determinarTipoRed(
  primaria: "wired" | "wifi" | "unknown",
  cableActivo: boolean,
  wifiActiva: boolean,
): TipoRed {
  if (primaria === "wired" && cableActivo) return "wired"
  if (primaria === "wifi" && wifiActiva) return "wifi"
  if (cableActivo) return "wired"
  if (wifiActiva) return "wifi"
  return "none"
}
