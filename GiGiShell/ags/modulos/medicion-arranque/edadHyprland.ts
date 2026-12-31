// modulos/medicion-arranque/edadHyprland.ts — cuánto lleva Hyprland en marcha.
//
// Es la misma cuenta que hace `hypr/scripts/wallpaper.sh` (`edad_hyprland_ms`) para la espera del
// fondo al arrancar: si una cambia, la otra también. Se sube por la cadena de padres desde este
// proceso hasta el primero que se llame `Hyprland` (AGS sale de un `exec_cmd` suyo) o, si no
// cuelga de él, se busca en /proc; y se resta su `starttime` (campo 22 de /proc/<pid>/stat, en
// tics de reloj) a /proc/uptime. Sin procesos: solo lecturas de /proc, y solo al medir.

import GLib from "gi://GLib"
import { leerDatosProceso, leerSegundosDesdeArranque } from "../../servicios/aplicaciones/procfs"

/** `sysconf(_SC_CLK_TCK)`: 100 en todas las arquitecturas de Linux de escritorio. */
const TICS_POR_SEGUNDO = 100

/** Hyprland por la cadena de padres: lo normal, porque AGS sale de un `exec_cmd` suyo. */
function inicioPorPadres(): number | null {
  let pid: number | "self" = "self"
  for (let i = 0; i < 16; i++) {
    const stat = leerDatosProceso(pid)
    if (!stat) return null
    if (stat.nombre === "Hyprland") return stat.inicioTics
    if (stat.padre <= 1) return null
    pid = stat.padre
  }
  return null
}

/** Respaldo con AGS relanzado a mano (desenganchado de Hyprland): el `Hyprland` más reciente. */
function inicioPorBusqueda(): number | null {
  let mejor: number | null = null
  try {
    const dir = GLib.Dir.open("/proc", 0)
    try {
      for (let nombre = dir.read_name(); nombre !== null; nombre = dir.read_name()) {
        if (!/^\d+$/.test(nombre)) continue
        const stat = leerDatosProceso(Number(nombre))
        if (stat?.nombre === "Hyprland" && (mejor === null || stat.inicioTics > mejor)) mejor = stat.inicioTics
      }
    } finally {
      dir.close()
    }
  } catch {
    return null
  }
  return mejor
}

/** Milisegundos desde que arrancó el Hyprland de esta sesión, o null si no se encuentra. */
export function edadHyprlandMs(): number | null {
  const uptime = leerSegundosDesdeArranque()
  if (uptime === null) return null
  const inicio = inicioPorPadres() ?? inicioPorBusqueda()
  return inicio === null ? null : Math.round(uptime * 1000 - inicio * 1000 / TICS_POR_SEGUNDO)
}
