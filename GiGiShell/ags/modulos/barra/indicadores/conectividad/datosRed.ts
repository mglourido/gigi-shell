/** Lógica pura del indicador de red. */
export function clasesBarraRed(indice: number, cantidadActivas: number): string[] {
  const clases = ["network-bar", `bar-${indice + 1}`]
  if (indice < cantidadActivas) clases.push("active")
  return clases
}
