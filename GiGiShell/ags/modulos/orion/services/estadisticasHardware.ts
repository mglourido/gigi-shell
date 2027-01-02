import { execAsync } from "ags/process"
import { readFile } from "ags/file"
import GLib from "gi://GLib"
import {
  repartirGpus, lectorDe, estaEnUso, usoDesdeReposo, formatearVram, sufijoFabricante,
  type GpuDetectada,
} from "../data/gpus.modelo"

export interface EstadoGpu { visible: boolean; pct: number; texto: string }
export interface EstadoHardware {
  cpuPct: number
  ramUsed: string
  ramPct: number
  iGpu: EstadoGpu
  dGpu: EstadoGpu
  vram: EstadoGpu
  tituloDGpu: string
}
export type ActualizacionHardware = Partial<EstadoHardware>

interface GpuMedida extends GpuDetectada {
  prevReposo: number
  prevInstante: number
}

/** Puertos de E/S que pueden cambiar con Linux, los drivers o la herramienta NVIDIA. */
export interface FuenteHardware {
  leer(ruta: string): string
  listar(ruta: string): string[]
  leerNombreDriver(ruta: string): string
  monotonoMs(): number
  nvidiaSmi(pci: string): Promise<string>
}

const GPU_OCULTA: EstadoGpu = { visible: false, pct: 0, texto: "" }

function fuenteHardwareReal(): FuenteHardware {
  return {
    leer: (ruta) => readFile(ruta),
    listar: (ruta) => {
      const dir = GLib.Dir.open(ruta, 0)
      try {
        const nombres: string[] = []
        for (let nombre = dir.read_name(); nombre !== null; nombre = dir.read_name()) nombres.push(nombre)
        return nombres
      } finally { dir.close() }
    },
    leerNombreDriver: (ruta) => GLib.path_get_basename(GLib.file_read_link(ruta)),
    monotonoMs: () => GLib.get_monotonic_time() / 1000,
    nvidiaSmi: (pci) => execAsync([
      "nvidia-smi", "-i", pci,
      "--query-gpu=utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits",
    ]),
  }
}

/** Lector de métricas con la política de hardware separada del widget de GTK. */
export function crearSondeadorHardware(
  publicar: (actualizacion: ActualizacionHardware) => void,
  fuente: FuenteHardware = fuenteHardwareReal(),
) {
  let prevIdle = 0
  let prevTotal = 0
  let gpuIntegrada: GpuMedida | null = null
  let gpuDedicada: GpuMedida | null = null

  const leerTexto = (ruta: string): string | null => {
    try { return fuente.leer(ruta).trim() } catch (_) { return null }
  }

  function detectarGpus(): GpuDetectada[] {
    try {
      return fuente.listar("/sys/bus/pci/devices").flatMap((pci) => {
        const ruta = `/sys/bus/pci/devices/${pci}`
        if (!(leerTexto(`${ruta}/class`) ?? "").startsWith("0x03")) return []
        let driver = ""
        try { driver = fuente.leerNombreDriver(`${ruta}/driver`) } catch (_) {}
        const vram = driver === "amdgpu"
          ? Number.parseInt(leerTexto(`${ruta}/mem_info_vram_total`) ?? "", 10)
          : NaN
        return [{ ruta, pci, vendor: leerTexto(`${ruta}/vendor`) ?? "", driver,
          vramTotal: Number.isFinite(vram) ? vram : null }]
      }).sort((a, b) => a.pci.localeCompare(b.pci))
    } catch (_) { return [] }
  }

  function redetectarGpus() {
    const { integrada, dedicada } = repartirGpus(detectarGpus())
    const medir = (g: GpuDetectada | null): GpuMedida | null => g ? { ...g, prevReposo: -1, prevInstante: 0 } : null
    gpuIntegrada = medir(integrada)
    gpuDedicada = medir(dedicada)
    const sufijo = dedicada ? sufijoFabricante(dedicada.vendor) : ""
    publicar({ tituloDGpu: sufijo ? `GPU·${sufijo}` : "GPU" })
  }

  function leerCpu() {
    try {
      const partes = fuente.leer("/proc/stat").split("\n")[0].trim().split(/\s+/).slice(1).map(Number)
      const idle = partes[3]
      const total = partes.reduce((a, b) => a + b, 0)
      if (prevTotal > 0) {
        const dIdle = idle - prevIdle
        const dTotal = total - prevTotal
        if (dTotal > 0) publicar({ cpuPct: Math.round(100 - (dIdle / dTotal) * 100) })
      }
      prevIdle = idle
      prevTotal = total
    } catch (_) {}
  }

  function leerRam() {
    try {
      const lines = fuente.leer("/proc/meminfo").split("\n")
      const get = (k: string) => parseInt(lines.find((l) => l.startsWith(k))?.split(/\s+/)[1] ?? "0")
      const total = get("MemTotal:")
      const used = total - get("MemFree:") - get("Buffers:") - get("Cached:")
      publicar({ ramUsed: (used / 1024 / 1024).toFixed(1), ramPct: Math.round((used / total) * 100) })
    } catch (_) {}
  }

  function tarjetaDrm(g: GpuDetectada): string | null {
    try {
      const nombre = fuente.listar(`${g.ruta}/drm`).find((n) => /^card\d+$/.test(n))
      return nombre ? `${g.ruta}/drm/${nombre}` : null
    } catch (_) { return null }
  }

  function usoPorReposo(g: GpuMedida, ruta: string): number | null {
    const reposo = Number.parseInt(leerTexto(ruta) ?? "", 10)
    if (!Number.isFinite(reposo)) return null
    const ahora = fuente.monotonoMs()
    const porcentaje = usoDesdeReposo(reposo, g.prevReposo, ahora - g.prevInstante)
    g.prevReposo = reposo
    g.prevInstante = ahora
    return porcentaje
  }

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
      default: return null
    }
  }

  function enUso(g: GpuMedida) {
    return estaEnUso(leerTexto(`${g.ruta}/power/runtime_status`))
  }

  function actualizarIntegrada() {
    const g = gpuIntegrada
    if (!g || !enUso(g)) {
      if (g) g.prevReposo = -1
      publicar({ iGpu: GPU_OCULTA })
      return
    }
    const uso = lectorDe(g) === "nvidia-smi" ? null : leerUsoSysfs(g)
    if (!uso) { publicar({ iGpu: GPU_OCULTA }); return }
    publicar({ iGpu: { visible: true, pct: uso.pct,
      texto: uso.mhz !== null ? `${uso.pct}%·${uso.mhz}M` : `${uso.pct}%` } })
  }

  async function actualizarDedicada(conNvidiaSmi: boolean) {
    const g = gpuDedicada
    if (!g || !enUso(g)) {
      if (g) g.prevReposo = -1
      publicar({ dGpu: GPU_OCULTA, vram: GPU_OCULTA })
      return
    }
    if (lectorDe(g) === "nvidia-smi") {
      if (!conNvidiaSmi) return
      try {
        const salida = await fuente.nvidiaSmi(g.pci)
        const [pct, usadaMb, totalMb] = salida.trim().split(", ").map((s) => parseFloat(s.trim()))
        if (![pct, usadaMb, totalMb].every(Number.isFinite)) throw new Error(salida)
        publicar({
          dGpu: { visible: true, pct: Math.round(pct), texto: `${Math.round(pct)}%` },
          vram: { visible: true, pct: Math.round((usadaMb / totalMb) * 100), texto: formatearVram(usadaMb) },
        })
      } catch (_) { publicar({ dGpu: GPU_OCULTA, vram: GPU_OCULTA }) }
      return
    }
    const uso = leerUsoSysfs(g)
    if (!uso) { publicar({ dGpu: GPU_OCULTA, vram: GPU_OCULTA }); return }
    const usada = Number.parseInt(leerTexto(`${g.ruta}/mem_info_vram_used`) ?? "", 10)
    const memoria = lectorDe(g) === "amdgpu" && Number.isFinite(usada) && g.vramTotal
      ? { visible: true, pct: Math.round((usada / g.vramTotal) * 100), texto: formatearVram(usada / 1024 ** 2) }
      : GPU_OCULTA
    publicar({ dGpu: { visible: true, pct: uso.pct, texto: `${uso.pct}%` }, vram: memoria })
  }

  return {
    iniciar() {
      prevTotal = 0
      prevIdle = 0
      redetectarGpus()
      publicar({ iGpu: GPU_OCULTA, dGpu: GPU_OCULTA, vram: GPU_OCULTA })
    },
    tick(conNvidiaSmi: boolean) {
      leerCpu()
      leerRam()
      actualizarIntegrada()
      void actualizarDedicada(conNvidiaSmi)
    },
  }
}
