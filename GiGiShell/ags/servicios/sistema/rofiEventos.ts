export type EventoCapaRofi =
  | { tipo: "abierta"; namespace: string }
  | { tipo: "cerrada"; namespace: string }
  | { tipo: "escritorio"; datos: string }

export const esCapaRofi = (namespace: string) => namespace.trim().toLowerCase().startsWith("rofi")

export interface FuenteEventosHyprland {
  connect(senal: "event", callback: (_origen: unknown, nombre: string, datos: string) => void): number
  disconnect(id: number): void
}

/** Comparte una sola señal de Hyprland y traduce sus eventos crudos a cambios de Rofi. */
export function crearObservadorCapaRofi(hyprland: FuenteEventosHyprland) {
  const suscriptores = new Set<(evento: EventoCapaRofi) => void>()
  let conexion: number | null = null
  let abierta = false

  // La señal es compartida: un suscriptor que falle no puede dejar sin el evento a los demás.
  const emitir = (evento: EventoCapaRofi) => {
    for (const suscriptor of [...suscriptores]) {
      try { suscriptor(evento) } catch (error) { console.error("Error atendiendo a Rofi", error) }
    }
  }

  const alEvento = (_origen: unknown, nombre: string, datos: string) => {
    if (nombre === "openlayer" && esCapaRofi(datos)) {
      abierta = true
      emitir({ tipo: "abierta", namespace: datos })
    } else if (nombre === "closelayer" && esCapaRofi(datos)) {
      abierta = false
      emitir({ tipo: "cerrada", namespace: datos })
    } else if (nombre === "workspacev2") {
      emitir({ tipo: "escritorio", datos })
    }
  }

  return {
    estaAbierta: () => abierta,
    marcarCerrada: () => { abierta = false },
    suscribir(suscriptor: (evento: EventoCapaRofi) => void): () => void {
      suscriptores.add(suscriptor)
      if (conexion === null) conexion = hyprland.connect("event", alEvento)
      let activa = true
      return () => {
        if (!activa) return
        activa = false
        suscriptores.delete(suscriptor)
        if (suscriptores.size === 0 && conexion !== null) {
          hyprland.disconnect(conexion)
          conexion = null
          abierta = false
        }
      }
    },
  }
}
