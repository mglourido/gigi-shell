import AstalWp from "gi://AstalWp"

type InstanciaWirePlumber = NonNullable<ReturnType<typeof AstalWp.get_default>>
let instancia: InstanciaWirePlumber | null = null

/** Acceso a la instancia de WirePlumber de la sesión. Los fallos de arranque se
 * representan como `null` para que cada consumidor pueda mostrar su estado vacío. */
export function obtenerWirePlumber() {
  if (instancia) return instancia
  try {
    instancia = AstalWp.get_default() ?? null
    return instancia
  } catch (_) {
    return null
  }
}

export function obtenerAudioWirePlumber() {
  try { return obtenerWirePlumber()?.audio ?? null } catch (_) { return null }
}
