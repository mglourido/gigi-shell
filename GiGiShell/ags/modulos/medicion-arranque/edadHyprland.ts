// modulos/medicion-arranque/edadHyprland.ts — cuánto lleva Hyprland en marcha.
//
// Es la misma cuenta que hace `hypr/scripts/wallpaper.sh` (`edad_hyprland_ms`) para la espera del
// fondo al arrancar: si una cambia, la otra también. Se sube por la cadena de padres desde este
// proceso hasta el primero que se llame `Hyprland` (AGS sale de un `exec_cmd` suyo) o, si no
// cuelga de él, se busca en /proc; y se resta su `starttime` (campo 22 de /proc/<pid>/stat, en
// tics de reloj) a /proc/uptime. Sin procesos: solo lecturas de /proc, y solo al medir.

import GLib from "gi://GLib"

/** `sysconf(_SC_CLK_TCK)`: 100 en todas las arquitecturas de Linux de escritorio. */
const TICS_POR_SEGUNDO = 100

/** Campos de /proc/<pid>/stat que interesan. El nombre va entre paréntesis y puede llevar espacios. */
export function leerStat(texto: string): { nombre: string, padre: number, inicioTics: number } | null {
  const abre = texto.indexOf("(")
  const cierra = texto.lastIndexOf(")")
  if (abre < 0 || cierra < abre) return null
  // Tras el paréntesis, el campo 3 (estado) es el índice 0.
  const resto = texto.slice(cierra + 2).split(" ")
  const padre = Number(resto[1])
  const inicioTics = Number(resto[19])
  if (!Number.isFinite(padre) || !Number.isFinite(inicioTics)) return null
  return { nombre: texto.slice(abre + 1, cierra), padre, inicioTics }
}

function leer(ruta: string): string | null {
  try {
    const [ok, bytes] = GLib.file_get_contents(ruta)
    return ok ? new TextDecoder().decode(bytes) : null
  } catch {
    return null
  }
}

/** Hyprland por la cadena de padres: lo normal, porque AGS sale de un `exec_cmd` suyo. */
function inicioPorPadres(): number | null {
  let pid = "self"
  for (let i = 0; i < 16; i++) {
    const stat = leerStat(leer(`/proc/${pid}/stat`) ?? "")
    if (!stat) return null
    if (stat.nombre === "Hyprland") return stat.inicioTics
    if (stat.padre <= 1) return null
    pid = String(stat.padre)
  }
  return null
}

/** Respaldo con AGS relanzado a mano (desenganchado de Hyprland): el `Hyprland` más reciente. */
function inicioPorBusqueda(): number | null {
  let mejor: number | null = null
  try {
    const dir = GLib.Dir.open("/proc", 0)
    for (let nombre = dir.read_name(); nombre !== null; nombre = dir.read_name()) {
      if (!/^\d+$/.test(nombre)) continue
      const stat = leerStat(leer(`/proc/${nombre}/stat`) ?? "")
      if (stat?.nombre === "Hyprland" && (mejor === null || stat.inicioTics > mejor)) mejor = stat.inicioTics
    }
    dir.close()
  } catch {
    return null
  }
  return mejor
}

/** Milisegundos desde que arrancó el Hyprland de esta sesión, o null si no se encuentra. */
export function edadHyprlandMs(): number | null {
  const uptime = Number(leer("/proc/uptime")?.split(" ")[0])
  if (!Number.isFinite(uptime)) return null
  const inicio = inicioPorPadres() ?? inicioPorBusqueda()
  return inicio === null ? null : Math.round(uptime * 1000 - inicio * 1000 / TICS_POR_SEGUNDO)
}
