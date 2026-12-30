/** Lógica pura del indicador de red. */
export function barrasActivas(intensidad: number): number {
  if (intensidad >= 80) return 4
  if (intensidad >= 60) return 3
  if (intensidad >= 35) return 2
  if (intensidad >= 15) return 1
  return 0
}

export function clasesBarraRed(indice: number, cantidadActivas: number): string[] {
  const clases = ["network-bar", `bar-${indice + 1}`]
  if (indice < cantidadActivas) clases.push("active")
  return clases
}
