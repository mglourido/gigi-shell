/** Próximo cambio visible de una cuenta atrás que redondea hacia arriba. */
export function msHastaSiguienteTick(ms: number, resolucionMs = 1000): number {
  const resto = Math.max(0, ms) % resolucionMs
  return resto === 0 ? resolucionMs : resto
}

/** Próximo múltiplo para una cuenta ascendente o para un reloj de pared. */
export function msHastaSiguienteTickAscendente(ms: number, resolucionMs = 100): number {
  const resto = ((ms % resolucionMs) + resolucionMs) % resolucionMs
  return resolucionMs - resto
}
