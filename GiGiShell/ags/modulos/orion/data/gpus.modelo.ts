// Qué GPU es la integrada y cuál la dedicada, para las métricas de Inicio
// (`components/sections/home/estadisticasSistema.tsx`). Lógica PURA, con test.
//
// Antes solo se contemplaban una Intel (i915, por RC6) como «iGPU» y una NVIDIA
// como «GPU·NV»: en un sobremesa con una AMD dedicada la tarjeta de la iGPU se
// quedaba fija en 0 % (no había i915) y la dedicada no salía nunca. Ahora cada
// tarjeta DRM se clasifica por fabricante y driver, y se lee con lo que su driver
// expone (ver `lectorDe`).

export const VENDOR_INTEL = "0x8086"
export const VENDOR_AMD = "0x1002"
export const VENDOR_NVIDIA = "0x10de"

export type ClaseGpu = "integrada" | "dedicada"

/** Lo que se sabe de una tarjeta sin despertarla (todo sale de sysfs sin tocar el aparato). */
export interface GpuDetectada {
  /** `/sys/class/drm/cardN`. */
  ruta: string
  /** Dirección PCI (`0000:03:00.0`), la que entiende `nvidia-smi -i`. */
  pci: string
  vendor: string
  /** Nombre del driver enlazado (`amdgpu`, `i915`, `xe`, `nvidia`…). */
  driver: string
  /** VRAM total en bytes si el driver la publica (amdgpu), si no `null`. */
  vramTotal: number | null
}

/** Cómo se mide el uso de una tarjeta. `null`: el driver no da nada legible sin coste. */
export type Lector = "amdgpu" | "i915" | "xe" | "nvidia-smi"

export function lectorDe(g: GpuDetectada): Lector | null {
  switch (g.driver) {
    case "amdgpu": return "amdgpu"
    case "i915": return "i915"
    case "xe": return "xe"
    case "nvidia": return "nvidia-smi"
    default: return null
  }
}

// Una APU de AMD reserva poca memoria propia; una dedicada nunca baja de aquí.
const VRAM_MIN_DEDICADA = 3 * 1024 ** 3

/**
 * Integrada o dedicada, mirando también las demás tarjetas del equipo:
 *   - NVIDIA: dedicada. Intel: integrada (una Arc dedicada saldría como integrada,
 *     pero con la etiqueta como único efecto).
 *   - AMD: depende de con quién esté. Junto a una Intel es la dedicada; junto a una
 *     NVIDIA, la integrada (portátil Ryzen + NVIDIA); entre dos AMD, la de menos
 *     VRAM es la integrada; sola, decide su VRAM (una APU reserva poca).
 */
export function clasificar(g: GpuDetectada, todas: GpuDetectada[]): ClaseGpu {
  if (g.vendor === VENDOR_NVIDIA) return "dedicada"
  if (g.vendor === VENDOR_INTEL) return "integrada"
  const otras = todas.filter((o) => o !== g)
  if (g.vendor === VENDOR_AMD) {
    if (otras.some((o) => o.vendor === VENDOR_INTEL)) return "dedicada"
    if (otras.some((o) => o.vendor === VENDOR_NVIDIA)) return "integrada"
    const otraAmd = otras.find((o) => o.vendor === VENDOR_AMD)
    if (otraAmd) return (g.vramTotal ?? 0) < (otraAmd.vramTotal ?? 0) ? "integrada" : "dedicada"
    return g.vramTotal !== null && g.vramTotal < VRAM_MIN_DEDICADA ? "integrada" : "dedicada"
  }
  return "dedicada"
}

/** La integrada y la dedicada que se van a medir (la primera de cada clase con lector). */
export function repartirGpus(todas: GpuDetectada[]): { integrada: GpuDetectada | null; dedicada: GpuDetectada | null } {
  let integrada: GpuDetectada | null = null
  let dedicada: GpuDetectada | null = null
  for (const g of todas) {
    if (lectorDe(g) === null) continue
    if (clasificar(g, todas) === "integrada") integrada ??= g
    else dedicada ??= g
  }
  return { integrada, dedicada }
}

/**
 * Si la tarjeta está EN USO según runtime PM (`power/runtime_status`). Suspendida
 * (o suspendiéndose) no se muestra ni se lee: leer su uso la despertaría (nvidia-smi
 * siempre; `gpu_busy_percent` de amdgpu en kernels sin `get_if_active`). Un estado
 * ilegible o `unsupported` cuenta como en uso: sin runtime PM no puede dormirse.
 */
export function estaEnUso(runtimeStatus: string | null): boolean {
  const s = (runtimeStatus ?? "").trim()
  return s !== "suspended" && s !== "suspending"
}

/** Uso en % a partir del delta de residencia en reposo (RC6 de i915, gtidle de xe). */
export function usoDesdeReposo(reposoMs: number, prevReposoMs: number, transcurridoMs: number): number {
  if (prevReposoMs < 0 || transcurridoMs <= 0) return 0
  const enReposo = (reposoMs - prevReposoMs) / transcurridoMs
  return Math.max(0, Math.min(100, Math.round(100 - enReposo * 100)))
}

/** "512M" / "3.4G" desde MiB. */
export function formatearVram(mib: number): string {
  return mib >= 1024 ? `${(mib / 1024).toFixed(1)}G` : `${Math.round(mib)}M`
}

/** Sufijo corto del fabricante para el título de la tarjeta («GPU·AMD»). */
export function sufijoFabricante(vendor: string): string {
  if (vendor === VENDOR_NVIDIA) return "NV"
  if (vendor === VENDOR_AMD) return "AMD"
  if (vendor === VENDOR_INTEL) return "INTEL"
  return ""
}
