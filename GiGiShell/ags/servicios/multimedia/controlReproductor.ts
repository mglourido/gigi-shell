import { execAsync } from "ags/process"
import Gio from "gi://Gio"

function nombrePlayerctl(bus: string): string {
  return bus.replace(/^org\.mpris\.MediaPlayer2\./, "")
}

export async function cambiarPista(bus: string, direccion: "previous" | "next"): Promise<void> {
  const nombre = nombrePlayerctl(bus)
  if (nombre) await execAsync(["playerctl", "-p", nombre, direccion])
}

export async function leerDuracionPublicada(bus: string): Promise<string> {
  const nombre = nombrePlayerctl(bus)
  return nombre ? execAsync(["playerctl", "-p", nombre, "metadata", "mpris:length"]) : ""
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
