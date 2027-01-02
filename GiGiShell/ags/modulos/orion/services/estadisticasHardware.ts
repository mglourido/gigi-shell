// Muestreo de CPU, RAM y GPUs de la franja de métricas de Orion: /proc, sysfs de cada driver y
// nvidia-smi. Cuándo se muestrea lo decide la vista (`components/sections/home/estadisticasSistema.tsx`).

import { createState } from "ags"
import { readFile } from "ags/file"
import GLib from "gi://GLib"
import {
  repartirGpus, lectorDe, estaEnUso, usoDesdeReposo, formatearVram, sufijoFabricante,
  type GpuDetectada,
} from "../data/gpus.modelo"
import { leerNvidiaSmi } from "../../../servicios/sistema/nvidiaSmi"

// ── Estado ────────────────────────────────────────────────────────────────────

export const [cpuPct,     setCpuPct]     = createState(0)
export const [ramUsed,    setRamUsed]    = createState("0.0")
export const [ramPct,     setRamPct]     = createState(0)
// GPUs: la integrada y la dedicada, cada una VISIBLE solo si existe y está en uso
// (una suspendida por runtime PM no se enseña ni se lee; ver `actualizarDedicada`).
type EstadoGpu = { visible: boolean; pct: number; texto: string }
const GPU_OCULTA: EstadoGpu = { visible: false, pct: 0, texto: "" }
export const [iGpu,       setIGpu]       = createState<EstadoGpu>(GPU_OCULTA)
export const [dGpu,       setDGpu]       = createState<EstadoGpu>(GPU_OCULTA)
export const [vram,       setVram]       = createState<EstadoGpu>(GPU_OCULTA)
export const [tituloDGpu, setTituloDGpu] = createState("GPU")

// ── CPU (delta) ───────────────────────────────────────────────────────────────

let prevIdle  = 0
let prevTotal = 0

function updateCpu() {
  try {
    const parts = readFile("/proc/stat").split("\n")[0].trim().split(/\s+/).slice(1).map(Number)
    const idle  = parts[3]
    const total = parts.reduce((a, b) => a + b, 0)
    if (prevTotal > 0) {
      const dIdle  = idle  - prevIdle
      const dTotal = total - prevTotal
      if (dTotal > 0) setCpuPct(Math.round(100 - (dIdle / dTotal) * 100))
    }
    prevIdle  = idle
    prevTotal = total
  } catch (_) {}
}

// ── RAM ───────────────────────────────────────────────────────────────────────

function updateRam() {
  try {
    const lines = readFile("/proc/meminfo").split("\n")
    const get = (k: string) => parseInt(lines.find(l => l.startsWith(k))?.split(/\s+/)[1] ?? "0")
    const total = get("MemTotal:")
    const free  = get("MemFree:")
    const bufs  = get("Buffers:")
    const cache = get("Cached:")
    const used  = total - free - bufs - cache
    setRamUsed((used / 1024 / 1024).toFixed(1))
    setRamPct(Math.round((used / total) * 100))
  } catch (_) {}
}

// ── GPUs (integrada y dedicada, de cualquier fabricante) ─────────────────────
// Se detectan por sysfs (clase PCI 0x03 de `/sys/bus/pci/devices`, sin `lspci`,
// que despierta una GPU en D3cold) al empezar cada sondeo, y se clasifican con
// `data/gpus.modelo.ts`. Antes había una iGPU Intel en `card2` (luego la primera
// `cardN` con RC6) y una NVIDIA, y nada más: con una AMD dedicada la tarjeta
// «iGPU» se quedaba en 0 % y la dedicada no salía nunca.
//
// REGLA DE NO DESPERTAR: antes de leer nada que dependa del aparato se mira
// `power/runtime_status` del dispositivo PCI, que no lo toca. Suspendida, la tarjeta
// se oculta y no se lee: `nvidia-smi` la sacaría de D3cold siempre, y
// `gpu_busy_percent` de amdgpu también en kernels anteriores a su
// `pm_runtime_get_if_active`. Lo que sí se lee siempre (clase, fabricante, enlace
// del driver, `mem_info_vram_total`) son datos en caché del kernel.

interface GpuMedida extends GpuDetectada {
  /** Para RC6 (i915) y gtidle (xe): última residencia en reposo y cuándo se leyó. */
  prevReposo: number
  prevInstante: number
}

let gpuIntegrada: GpuMedida | null = null
let gpuDedicada: GpuMedida | null = null

function leerTexto(ruta: string): string | null {
  try { return readFile(ruta).trim() } catch (_) { return null }
}

function nombreEnlace(ruta: string): string {
  try { return GLib.path_get_basename(GLib.file_read_link(ruta)) } catch (_) { return "" }
}

function detectarGpus(): GpuDetectada[] {
  const lista: GpuDetectada[] = []
  try {
    const dir = GLib.Dir.open("/sys/bus/pci/devices", 0)
    for (let n = dir.read_name(); n !== null; n = dir.read_name()) {
      const ruta = `/sys/bus/pci/devices/${n}`
      if (!(leerTexto(`${ruta}/class`) ?? "").startsWith("0x03")) continue
      const driver = nombreEnlace(`${ruta}/driver`)
      const vram = driver === "amdgpu" ? Number.parseInt(leerTexto(`${ruta}/mem_info_vram_total`) ?? "", 10) : NaN
      lista.push({
        ruta, pci: n, vendor: leerTexto(`${ruta}/vendor`) ?? "", driver,
        vramTotal: Number.isFinite(vram) ? vram : null,
      })
    }
    dir.close()
  } catch (_) {}
  return lista.sort((a, b) => a.pci.localeCompare(b.pci))
}

/** La `cardN` DRM del dispositivo (i915 publica ahí RC6 y la frecuencia). */
function tarjetaDrm(g: GpuDetectada): string | null {
  try {
    const dir = GLib.Dir.open(`${g.ruta}/drm`, 0)
    let tarjeta: string | null = null
    for (let n = dir.read_name(); n !== null; n = dir.read_name()) {
      if (/^card\d+$/.test(n)) { tarjeta = `${g.ruta}/drm/${n}`; break }
    }
    dir.close()
    return tarjeta
  } catch (_) { return null }
}

function redetectarGpus() {
  const { integrada, dedicada } = repartirGpus(detectarGpus())
  const medir = (g: GpuDetectada | null): GpuMedida | null => g ? { ...g, prevReposo: -1, prevInstante: 0 } : null
  gpuIntegrada = medir(integrada)
  gpuDedicada = medir(dedicada)
  const sufijo = dedicada ? sufijoFabricante(dedicada.vendor) : ""
  setTituloDGpu(sufijo ? `GPU·${sufijo}` : "GPU")
}

/** Uso por residencia en reposo (i915: RC6; xe: gtidle). `null` si no se pudo leer. */
function usoPorReposo(g: GpuMedida, rutaReposo: string): number | null {
  const reposo = Number.parseInt(leerTexto(rutaReposo) ?? "", 10)
  if (!Number.isFinite(reposo)) return null
  const ahora = GLib.get_monotonic_time() / 1000
  const pct = usoDesdeReposo(reposo, g.prevReposo, ahora - g.prevInstante)
  g.prevReposo = reposo
  g.prevInstante = ahora
  return pct
}

/** Lectura síncrona de sysfs (amdgpu, i915, xe). `null`: no hay lectura válida. */
function leerUsoSysfs(g: GpuMedida): { pct: number; mhz: number | null } | null {
  switch (lectorDe(g)) {
    case "amdgpu": {
      const pct = Number.parseInt(leerTexto(`${g.ruta}/gpu_busy_percent`) ?? "", 10)
      return Number.isFinite(pct) ? { pct, mhz: null } : null
    }
    case "i915": {
      const card = tarjetaDrm(g)
      if (!card) return null
      const pct = usoPorReposo(g, `${card}/gt/gt0/rc6_residency_ms`)
      const mhz = Number.parseInt(leerTexto(`${card}/gt_cur_freq_mhz`) ?? "", 10)
      return pct === null ? null : { pct, mhz: Number.isFinite(mhz) ? mhz : null }
    }
    case "xe": {
      const pct = usoPorReposo(g, `${g.ruta}/tile0/gt0/gtidle/idle_residency_ms`)
      const mhz = Number.parseInt(leerTexto(`${g.ruta}/tile0/gt0/freq0/cur_freq`) ?? "", 10)
      return pct === null ? null : { pct, mhz: Number.isFinite(mhz) ? mhz : null }
    }
    default:
      return null
  }
}

function enUso(g: GpuMedida): boolean {
  return estaEnUso(leerTexto(`${g.ruta}/power/runtime_status`))
}

function actualizarIntegrada() {
  const g = gpuIntegrada
  if (!g || !enUso(g)) {
    // Al volver a estar en uso, el primer delta sería sobre todo el rato dormida.
    if (g) g.prevReposo = -1
    setIGpu(GPU_OCULTA)
    return
  }
  const uso = lectorDe(g) === "nvidia-smi" ? null : leerUsoSysfs(g)
  if (!uso) { setIGpu(GPU_OCULTA); return }
  setIGpu({ visible: true, pct: uso.pct, texto: uso.mhz !== null ? `${uso.pct}%·${uso.mhz}M` : `${uso.pct}%` })
}

async function actualizarDedicada(conNvidiaSmi: boolean) {
  const g = gpuDedicada
  if (!g || !enUso(g)) {
    if (g) g.prevReposo = -1
    setDGpu(GPU_OCULTA)
    setVram(GPU_OCULTA)
    return
  }
  if (lectorDe(g) === "nvidia-smi") {
    // nvidia-smi es un proceso entero: va a un tic de cada dos (ver `muestrear`).
    if (!conNvidiaSmi) return
    const medida = await leerNvidiaSmi(g.pci)
    if (!medida) {
      // Driver ausente o roto: sin dato que enseñar.
      setDGpu(GPU_OCULTA)
      setVram(GPU_OCULTA)
      return
    }
    setDGpu({ visible: true, pct: Math.round(medida.usoPct), texto: `${Math.round(medida.usoPct)}%` })
    setVram({ visible: true, pct: Math.round((medida.vramUsadaMb / medida.vramTotalMb) * 100), texto: formatearVram(medida.vramUsadaMb) })
    return
  }
  const uso = leerUsoSysfs(g)
  if (!uso) { setDGpu(GPU_OCULTA); setVram(GPU_OCULTA); return }
  setDGpu({ visible: true, pct: uso.pct, texto: `${uso.pct}%` })
  const usada = Number.parseInt(leerTexto(`${g.ruta}/mem_info_vram_used`) ?? "", 10)
  if (lectorDe(g) === "amdgpu" && Number.isFinite(usada) && g.vramTotal) {
    setVram({ visible: true, pct: Math.round((usada / g.vramTotal) * 100), texto: formatearVram(usada / 1024 ** 2) })
  } else {
    setVram(GPU_OCULTA)
  }
}

// CPU/RAM y las GPUs por sysfs son lecturas de micras; nvidia-smi es un spawn
// de proceso real (~lo más caro de este módulo con diferencia). Van a tics
// distintos: lo de sysfs cada 1000ms para que la franja se sienta fluida,
// nvidia-smi cada 2000ms (mitad de spawns) porque un uso de dGPU no cambia
// tan rápido como para necesitar la misma cadencia.
let _nvidiaTick = false

export function muestrear() {
  updateCpu()
  updateRam()
  actualizarIntegrada()
  _nvidiaTick = !_nvidiaTick
  void actualizarDedicada(_nvidiaTick)
}

/** Al volver a sondear: sin deltas viejos (darían un pico falso) y mirando de nuevo qué GPUs hay
 *  (una NVIDIA tras un MUX puede aparecer o irse del bus). No borra lo que se está enseñando. */
export function reiniciarMuestreo() {
  prevTotal = 0
  prevIdle = 0
  redetectarGpus()
  _nvidiaTick = false  // el siguiente `muestrear` lo pone a true → nvidia-smi también refresca al abrir
}
