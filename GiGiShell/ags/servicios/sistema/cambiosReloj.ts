const escuchas: (() => void)[] = []

export function alCambiarReloj(escucha: () => void) {
  escuchas.push(escucha)
}

export function notificarCambioReloj() {
  for (const escucha of escuchas) {
    try { escucha() }
    catch (error) { console.warn("[reloj] no se pudo refrescar:", error) }
  }
}
