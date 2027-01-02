// Contrato entre cava y la onda: el fichero que entiende cava y sus líneas ASCII de salida.
import { ESCALA_ESPECTRO } from "./normalizarEspectro.ts"

export const BANDAS = 13
export const FPS_CAVA = 30

/** `mono` permite las 13 bandas: la salida `stereo` predeterminada de cava exige un número par. */
export function configuracionCava(serial: number): string {
  return `
[general]
framerate = ${FPS_CAVA}
bars = ${BANDAS}
autosens = 0

[input]
method = pipewire
source = ${serial}.monitor
active = 0
sample_rate = 48000
sample_bits = 32

[output]
method = raw
raw_target = /dev/stdout
data_format = ascii
ascii_max_range = ${ESCALA_ESPECTRO}
channels = mono

[smoothing]
noise_reduction = 0
`.trimStart()
}

/** Convierte una línea ASCII de cava a niveles 0..1, o la descarta si no respeta el contrato. */
export function parsearFrameCava(linea: string): number[] | null {
  const valores: number[] = []
  for (const trozo of linea.split(";")) {
    if (trozo === "") continue
    const numero = Number(trozo)
    if (!Number.isFinite(numero)) return null
    valores.push(Math.min(1, Math.max(0, numero / ESCALA_ESPECTRO)))
  }
  return valores.length === BANDAS ? valores : null
}
