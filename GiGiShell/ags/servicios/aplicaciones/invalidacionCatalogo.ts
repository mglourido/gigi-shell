// Avisos de cambios en las aplicaciones instaladas para invalidar cachés derivadas.
type Invalidador = () => void

const invalidadores = new Set<{ fn: Invalidador }>()

/**
 * Registra un consumidor del catálogo. Cada uno se encarga de tirar su caché y,
 * si tiene UI montada, de volver a pintarla. Devuelve una función idempotente
 * para retirar el consumidor al terminar su ciclo de vida.
 */
export function registrarInvalidadorCatalogo(fn: Invalidador): () => void {
  const registro = { fn }
  invalidadores.add(registro)
  let registrado = true

  return () => {
    if (!registrado) return
    registrado = false
    invalidadores.delete(registro)
  }
}

/**
 * Avisa de que la lista de apps instaladas ya no es la que había.
 *
 * Cada invalidador va en su propio try: uno que falle (una sección a medio
 * desmontar) no puede dejar sin refrescar a los demás.
 */
export function invalidarCatalogoApps(): void {
  for (const { fn } of [...invalidadores]) {
    try { fn() } catch (_) {}
  }
}
