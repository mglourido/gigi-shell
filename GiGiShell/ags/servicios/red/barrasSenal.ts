/** Número de barras que se encienden para una intensidad de NetworkManager (0–100). */
export function barrasActivas(intensidad: number): number {
  if (intensidad >= 80) return 4
  if (intensidad >= 60) return 3
  if (intensidad >= 35) return 2
  if (intensidad >= 15) return 1
  return 0
}
