import GLib from "gi://GLib"

/** El primer campo de /proc/uptime incluye el tiempo en suspensión. */
export function leerSegundosDesdeArranque(): number | null {
  try {
    const [ok, contenido] = GLib.file_get_contents("/proc/uptime")
    if (!ok) return null
    const segundos = Number.parseFloat(new TextDecoder().decode(contenido))
    return Number.isFinite(segundos) ? segundos : null
  } catch {
    return null
  }
}
