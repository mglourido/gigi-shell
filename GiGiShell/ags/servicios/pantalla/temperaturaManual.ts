// Los controles manuales ofrecen este tramo. El horario admite un rango más amplio.
export const TEMPERATURA_MANUAL_MIN = 1500
export const TEMPERATURA_MANUAL_MAX = 6000

const RANGO = TEMPERATURA_MANUAL_MAX - TEMPERATURA_MANUAL_MIN

export function posicionDeTemperatura(temperatura: number) {
  return Math.max(0, Math.min(1, (temperatura - TEMPERATURA_MANUAL_MIN) / RANGO))
}

export function temperaturaDePosicion(posicion: number) {
  return Math.round(posicion * RANGO + TEMPERATURA_MANUAL_MIN)
}
