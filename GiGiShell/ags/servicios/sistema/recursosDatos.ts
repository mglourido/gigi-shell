export interface MuestraCpu { total: number; inactivo: number }

export function interpretarMuestraCpu(contenido: string): MuestraCpu | null {
  const partes = contenido.split("\n")[0]?.trim().split(/\s+/).slice(1).map(Number) ?? []
  if (partes.length < 4 || partes.some((valor) => !Number.isFinite(valor))) return null
  return {
    inactivo: partes[3] + (partes[4] || 0),
    // guest y guest_nice ya están incluidos en user y nice, respectivamente.
    total: partes.slice(0, 8).reduce((total, valor) => total + valor, 0),
  }
}

export function calcularUsoCpu(anterior: MuestraCpu, actual: MuestraCpu): number | null {
  const total = actual.total - anterior.total
  const inactivo = actual.inactivo - anterior.inactivo
  if (total <= 0) return null
  return Math.max(0, Math.min(100, Math.round(100 * (1 - inactivo / total))))
}

export function interpretarRamUsadaGiB(contenido: string): number | null {
  const valores = new Map<string, number>()
  for (const linea of contenido.split("\n")) {
    const coincidencia = linea.match(/^(MemTotal|MemAvailable):\s+(\d+)/)
    if (coincidencia) valores.set(coincidencia[1], Number(coincidencia[2]))
  }
  const total = valores.get("MemTotal")
  const disponible = valores.get("MemAvailable")
  if (total === undefined || disponible === undefined || total < disponible) return null
  return (total - disponible) / 1024 / 1024
}

export interface ProcesosTop { cpu: string | null; ram: string | null }

/**
 * Elige el proceso que más CPU y el que más RAM usan a partir de una sola salida de
 * `ps axch -o pcpu,rss,comm` (una línea por proceso, `comm` al final porque puede llevar espacios).
 * Equivale a quedarse con la primera línea de `--sort=-pcpu` y de `--sort=-rss`: en empate gana el
 * primero en orden de PID (comparación estricta). Una línea mal formada se salta.
 */
export function elegirProcesosTop(salida: string): ProcesosTop {
  let partesCpu: string[] | null = null
  let partesRam: string[] | null = null
  let maxCpu = -Infinity
  let maxRam = -Infinity
  for (const linea of salida.split("\n")) {
    const partes = linea.trim().split(/\s+/)
    if (partes.length < 3) continue
    const uso = Number(partes[0])
    const kib = Number(partes[1])
    if (Number.isFinite(uso) && uso > maxCpu) {
      maxCpu = uso
      partesCpu = partes
    }
    if (Number.isFinite(kib) && kib > maxRam) {
      maxRam = kib
      partesRam = partes
    }
  }
  return {
    cpu: partesCpu ? `${partesCpu.slice(2).join(" ")} (${partesCpu[0]}%)` : null,
    ram: partesRam ? `${partesRam.slice(2).join(" ")} (${(maxRam / 1024 / 1024).toFixed(1)}G)` : null,
  }
}
