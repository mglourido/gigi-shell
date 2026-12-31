function camposProcStat(stat: string | null | undefined): string[] | undefined {
  const cierre = stat?.lastIndexOf(")") ?? -1
  if (cierre < 0 || !stat) return
  return stat.slice(cierre + 1).trim().split(/\s+/)
}

/** Extrae el campo starttime (22) de /proc/<pid>/stat, aun si comm contiene espacios. */
export function extraerInicioProceso(stat: string | null | undefined): string | null {
  const camposDesdeEstado = camposProcStat(stat)
  // Tras `comm`, el índice 0 es state (campo 3); starttime (campo 22) queda en 19.
  return camposDesdeEstado?.[19] || null
}

/** Extrae el ppid (campo 4) de /proc/<pid>/stat, con el mismo cuidado con `comm`. */
export function extraerPadreProceso(stat: string | null | undefined): number | null {
  const camposDesdeEstado = camposProcStat(stat)
  // Tras `comm`, el índice 0 es state (campo 3); ppid (campo 4) queda en 1.
  const ppid = parseInt(camposDesdeEstado?.[1] ?? "", 10)
  return Number.isFinite(ppid) && ppid > 0 ? ppid : null
}

export function extraerDatosProceso(stat: string): { nombre: string, padre: number, inicioTics: number } | null {
  const abre = stat.indexOf("(")
  const cierra = stat.lastIndexOf(")")
  if (abre < 0 || cierra < abre) return null
  const campos = camposProcStat(stat)
  const padre = Number(campos?.[1])
  const inicioTics = Number(campos?.[19])
  if (!Number.isFinite(padre) || !Number.isFinite(inicioTics)) return null
  return { nombre: stat.slice(abre + 1, cierra), padre, inicioTics }
}
