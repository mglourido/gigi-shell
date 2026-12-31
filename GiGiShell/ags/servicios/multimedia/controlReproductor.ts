import { execAsync } from "ags/process"
import Gio from "gi://Gio"

function nombrePlayerctl(bus: string): string {
  return bus.replace(/^org\.mpris\.MediaPlayer2\./, "")
}

/** Único play/pausa de los reproductores de la barra, Ajustes rápidos y Orion. Va por MPRIS, así
 *  que en Spotify Connect también actúa sobre lo que suena en otro equipo. */
export function alternarReproduccion(reproductor: { play_pause(): void } | null | undefined): void {
  try { reproductor?.play_pause() } catch { /* el reproductor se ha cerrado */ }
}

export async function cambiarPista(bus: string, direccion: "previous" | "next"): Promise<void> {
  const nombre = nombrePlayerctl(bus)
  if (nombre) await execAsync(["playerctl", "-p", nombre, direccion])
}

export async function leerDuracionPublicada(bus: string): Promise<string> {
  const nombre = nombrePlayerctl(bus)
  return nombre ? execAsync(["playerctl", "-p", nombre, "metadata", "mpris:length"]) : ""
}

export function fijarPosicion(reproductor: { position: number }, segundos: number): boolean {
  try {
    reproductor.position = segundos
    return true
  } catch {
    return false
  }
}

/** Firefox puede anunciar la pista sin duración. Pause seguido de Play fuerza su publicación. */
export function prepararDuracionFirefox(bus: string): boolean {
  try {
    const conexion = Gio.bus_get_sync(Gio.BusType.SESSION, null)
    for (const metodo of ["Pause", "Play"]) {
      conexion.call_sync(
        bus, "/org/mpris/MediaPlayer2", "org.mpris.MediaPlayer2.Player", metodo,
        null, null, Gio.DBusCallFlags.NONE, 500, null,
      )
    }
    return true
  } catch {
    return false
  }
}
