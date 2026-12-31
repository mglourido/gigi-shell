import GLib from "gi://GLib"
import { extraerDatosProceso, extraerInicioProceso } from "./procesos"

function leerTexto(ruta: string): string | null {
  try {
    const [ok, contenido] = GLib.file_get_contents(ruta)
    return ok ? new TextDecoder().decode(contenido) : null
  } catch (_) {
    return null
  }
}

export function leerInicioProceso(pid: number): string | null {
  return extraerInicioProceso(leerTexto(`/proc/${pid}/stat`))
}

export function leerComandoProceso(pid: number): string | null {
  return leerTexto(`/proc/${pid}/cmdline`)
}

export function leerEjecutableProceso(pid: number): string | null {
  try { return GLib.file_read_link(`/proc/${pid}/exe`) }
  catch (_) { return null }
}

export function leerSegundosDesdeArranque(): number | null {
  const segundos = Number.parseFloat(leerTexto("/proc/uptime")?.split(" ")[0] ?? "")
  return Number.isFinite(segundos) ? segundos : null
}


export function leerDatosProceso(pid: number | "self") {
  const stat = leerTexto(`/proc/${pid}/stat`)
  return stat === null ? null : extraerDatosProceso(stat)
}
