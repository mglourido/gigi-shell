import { execAsync } from "ags/process"

export interface MedidaNvidia {
  usoPct: number
  vramUsadaMb: number
  vramTotalMb: number
}

/** Consulta una GPU por su dirección PCI; salida inválida o driver no disponible equivale a null. */
export async function leerNvidiaSmi(pci: string): Promise<MedidaNvidia | null> {
  try {
    const salida = await execAsync([
      "nvidia-smi", "-i", pci,
      "--query-gpu=utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits",
    ])
    const [usoPct, vramUsadaMb, vramTotalMb] = salida.trim().split(",").map((valor) => Number.parseFloat(valor.trim()))
    if (![usoPct, vramUsadaMb, vramTotalMb].every(Number.isFinite)
        || usoPct < 0 || vramUsadaMb < 0 || vramTotalMb <= 0) return null
    return { usoPct, vramUsadaMb, vramTotalMb }
  } catch (_) {
    return null
  }
}
