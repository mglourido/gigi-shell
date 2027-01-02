import type { TipoMezcla } from "./presetsApps"

/** Glifo de mute y volumen usado por las filas de dispositivos y streams. */
export function iconoMezcla(volumen: number, silenciado: boolean, tipo: TipoMezcla): string {
  if (tipo === "speaker") {
    if (silenciado || volumen === 0) return "󰝟"
    if (volumen < 0.33) return "󰕿"
    if (volumen < 0.66) return "󰖀"
    return "󰕾"
  }
  return silenciado ? "󰍭" : "󰍬"
}
