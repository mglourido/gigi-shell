import AstalBattery from "gi://AstalBattery"

/** Snapshot de batería que evita exponer el objeto de Astal a los consumidores. */
export interface DatosBateria {
  presente: boolean
  cargando: boolean
  fraccion: number
  porcentaje: number
  completa: boolean
  tiempoHastaCarga: number
  tiempoHastaDescarga: number
  tasaEnergia: number
}

export type SenalBateria =
  | "notify::percentage"
  | "notify::charging"
  | "notify::state"
  | "notify::is-present"
  | "notify::time-to-full"
  | "notify::time-to-empty"
  | "notify::energy-rate"

// AstalBattery mantiene un singleton del sistema. Se consulta una sola vez y se
// comparten snapshots y suscripciones para que cada vista no cree su propio límite.
const bateria = (() => {
  try { return AstalBattery.get_default() } catch (_) { return null }
})()

export function leerDatosBateria(): DatosBateria | null {
  if (!bateria) return null
  return {
    presente: !!bateria.isPresent,
    cargando: !!bateria.charging,
    fraccion: bateria.percentage ?? 0,
    porcentaje: Math.round((bateria.percentage ?? 0) * 100),
    completa: bateria.state === AstalBattery.State.FULLY_CHARGED,
    tiempoHastaCarga: bateria.timeToFull ?? 0,
    tiempoHastaDescarga: bateria.timeToEmpty ?? 0,
    tasaEnergia: bateria.energyRate ?? 0,
  }
}

/** Conecta señales del singleton y devuelve la desconexión correspondiente. */
export function observarBateria(senales: readonly SenalBateria[], alCambiar: () => void): () => void {
  if (!bateria) return () => {}
  const manejadores: number[] = []
  for (const senal of senales) {
    try { manejadores.push(bateria.connect(senal, alCambiar)) } catch (_) {}
  }
  return () => {
    for (const id of manejadores) {
      try { bateria.disconnect(id) } catch (_) {}
    }
  }
}
