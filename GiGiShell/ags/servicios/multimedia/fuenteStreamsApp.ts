import AstalWp from "gi://AstalWp"

/** Contrato mínimo que usa el mezclador por aplicación. */
export interface StreamAudio {
  volume: number
  connect(signal: string, callback: () => void): number
  disconnect(id: number): void
}

export interface FuenteStreamsApp {
  obtenerStreams(): StreamAudio[]
  conectar(signal: string, callback: () => void): number
  desconectar(id: number): void
}

interface AudioWp {
  get_streams(): StreamAudio[] | null
  connect(signal: string, callback: () => void): number
  disconnect(id: number): void
}

/** Adapta AstalWp a una interfaz pequeña que se puede simular en pruebas. */
export function crearFuenteStreamsApp(audio: AudioWp | null): FuenteStreamsApp | null {
  if (!audio) return null
  return {
    obtenerStreams: () => audio.get_streams() ?? [],
    conectar: (signal, callback) => audio.connect(signal, callback),
    desconectar: (id) => audio.disconnect(id),
  }
}

export function obtenerFuenteStreamsApp(): FuenteStreamsApp | null {
  try { return crearFuenteStreamsApp(AstalWp.get_default()?.audio ?? null) } catch (_) { return null }
}
