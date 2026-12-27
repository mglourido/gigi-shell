// Franja fija de métricas (CPU / iGPU / RAM / GPU dedicada / VRAM) al pie de la
// sección Inicio de Orion. Vive en su propio archivo porque el sondeo y el
// widget no comparten nada con la rejilla de apps favoritas de `favoritosFlow.tsx`
// más allá de montarse en la misma sección — ver `../HomeSection.tsx`.

import { Gtk } from "ags/gtk4"
import { execAsync } from "ags/process"
import { ticInicio } from "../../../data/ticInicio"
import { readFile } from "ags/file"
import { createState, type Accessor, onCleanup } from "ags"
import GObject from "gi://GObject"
import GLib from "gi://GLib"
import Pango from "gi://Pango"
import { orionVisible, activeSection } from "../../../state"
import {
  repartirGpus, lectorDe, estaEnUso, usoDesdeReposo, formatearVram, sufijoFabricante,
  type GpuDetectada,
} from "../../../data/gpus.modelo"

// ── State ─────────────────────────────────────────────────────────────────────

const [cpuPct,     setCpuPct]     = createState(0)
const [ramUsed,    setRamUsed]    = createState("0.0")
const [ramPct,     setRamPct]     = createState(0)
// GPUs: la integrada y la dedicada, cada una VISIBLE solo si existe y está en uso
// (una suspendida por runtime PM no se enseña ni se lee; ver `actualizarDedicada`).
type EstadoGpu = { visible: boolean; pct: number; texto: string }
const GPU_OCULTA: EstadoGpu = { visible: false, pct: 0, texto: "" }
const [iGpu,       setIGpu]       = createState<EstadoGpu>(GPU_OCULTA)
const [dGpu,       setDGpu]       = createState<EstadoGpu>(GPU_OCULTA)
const [vram,       setVram]       = createState<EstadoGpu>(GPU_OCULTA)
const [tituloDGpu, setTituloDGpu] = createState("GPU")

export const ALTURA_FRANJA_SISTEMA = 58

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
    // nvidia-smi es un proceso entero: va a un tic de cada dos (ver `tick`).
    if (!conNvidiaSmi) return
    try {
      const out = await execAsync([
        "nvidia-smi", "-i", g.pci,
        "--query-gpu=utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits",
      ])
      const [pct, usadaMb, totalMb] = out.trim().split(", ").map(s => parseFloat(s.trim()))
      if (![pct, usadaMb, totalMb].every(Number.isFinite)) throw new Error(out)
      setDGpu({ visible: true, pct: Math.round(pct), texto: `${Math.round(pct)}%` })
      setVram({ visible: true, pct: Math.round((usadaMb / totalMb) * 100), texto: formatearVram(usadaMb) })
    } catch (_) {
      // Driver ausente o roto: sin dato que enseñar.
      setDGpu(GPU_OCULTA)
      setVram(GPU_OCULTA)
    }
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

// ── Polling ───────────────────────────────────────────────────────────────────
// Las stats (CPU/RAM/GPU) sólo se ven en la sección de inicio de Orion. Para no
// consumir en reposo, el poll sólo corre mientras Orion está visible Y en
// "inicio"; se para al cerrar o al cambiar de sección. En reposo el consumo es
// cero.

let _sondeando = false

// CPU/RAM y las GPUs por sysfs son lecturas de micras; nvidia-smi es un spawn
// de proceso real (~lo más caro de este módulo con diferencia). Van a tics
// distintos: lo de sysfs cada 1000ms para que la franja se sienta fluida,
// nvidia-smi cada 2000ms (mitad de spawns) porque un uso de dGPU no cambia
// tan rápido como para necesitar la misma cadencia.
let _nvidiaTick = false

function tick() {
  updateCpu()
  updateRam()
  actualizarIntegrada()
  _nvidiaTick = !_nvidiaTick
  void actualizarDedicada(_nvidiaTick)
}

function pollShouldRun(): boolean {
  return orionVisible.get() && activeSection.get() === "inicio"
}

// El reloj es el tic COMPARTIDO de Inicio (`data/ticInicio.ts`), no uno propio:
// así las métricas y la barra de progreso de "Sonando" se refrescan en el mismo
// despertar. `_sondeando` solo marca si el sondeo está activo.
ticInicio.subscribe(() => { if (_sondeando) tick() })

function startPolling() {
  if (_sondeando) return
  // Resetea los acumuladores delta para que el primer tick tras reabrir no
  // muestre un pico falso calculado sobre todo el tiempo que estuvo cerrado.
  prevTotal = 0
  prevIdle = 0
  // Cada apertura vuelve a mirar qué GPUs hay (y pone a cero sus deltas): una
  // NVIDIA tras un MUX puede aparecer o irse del bus entre sesiones de Orion.
  redetectarGpus()
  _nvidiaTick = false  // el tick inmediato de abajo lo pone a true → nvidia-smi también refresca al abrir
  tick()  // refresco inmediato para no mostrar datos rancios al abrir
  _sondeando = true
}

function stopPolling() {
  _sondeando = false
}

function syncPolling() {
  if (pollShouldRun()) startPolling()
  else stopPolling()
}

orionVisible.subscribe(syncPolling)
activeSection.subscribe(syncPolling)

// Pie de métricas fijo: Orion lo monta fuera del viewport desplazable y sólo
// aparece en Inicio, donde también vive el polling que alimenta estos datos.
interface TarjetaMetricaProps {
  titulo: string | Accessor<string>
  valor: Accessor<string>
  progreso: Accessor<number>
  color: string
  visible?: Accessor<boolean>
}

// La tarjeta NO pide ancho: se reparte el que le da la franja (el de Orion, fijo).
// Con un mínimo propio (antes 120 px) cada GPU que aparecía acercaba la fila al
// borde de la layer y, pasado el límite, la ensanchaba — y la layer no vuelve a
// encogerse sola. Las métricas se adaptan a Orion, nunca al revés.
const ContenedorTarjetaMetrica = GObject.registerClass(
  class ContenedorTarjetaMetrica extends Gtk.Widget {
    private contenido: Gtk.Widget | null = null

    establecerContenido(contenido: Gtk.Widget) {
      this.contenido?.unparent()
      this.contenido = contenido
      contenido.set_parent(this)
    }

    vfunc_measure(orientation: Gtk.Orientation, _forSize: number) {
      if (orientation === Gtk.Orientation.HORIZONTAL) {
        return [0, 0, -1, -1]
      }
      return this.contenido?.measure(Gtk.Orientation.VERTICAL, -1) ?? [0, 0, -1, -1]
    }

    vfunc_size_allocate(width: number, height: number, baseline: number) {
      this.contenido?.allocate(width, height, baseline, null)
    }
  },
)

function TarjetaMetrica({ titulo, valor, progreso, color, visible }: TarjetaMetricaProps) {
  const contenido = (
    <box
      cssClasses={["sys-card"]}
      orientation={Gtk.Orientation.VERTICAL}
      hexpand
    >
      <label label={titulo} cssClasses={["sys-label"]} halign={Gtk.Align.START} />
      <label
        cssClasses={["sys-val"]}
        halign={Gtk.Align.START}
        maxWidthChars={8}
        ellipsize={Pango.EllipsizeMode.END}
        label={valor}
      />
      <box cssClasses={["sys-bar"]}>
        <box
          cssClasses={["sys-fill", color]}
          hexpand
          css={progreso(valorActual => {
            const fraccion = Math.max(0, Math.min(1, valorActual))
            // Con backdrop-filter, GTK 4.24 puede invertir scaleX(0) al calcular
            // la máscara de las esquinas y acabar en SIGSEGV por límites infinitos.
            // Opacidad cero conserva la barra vacía sin una transformación singular.
            if (!Number.isFinite(fraccion) || fraccion === 0) {
              return ".sys-fill { opacity: 0; transform: none; }"
            }
            return `.sys-fill { transform-origin: left center; transform: scaleX(${fraccion}); }`
          })}
        />
      </box>
    </box>
  ) as unknown as Gtk.Widget

  const limite = new ContenedorTarjetaMetrica({ hexpand: true })
  limite.establecerContenido(contenido)
  // Se desemparenta aquí y no en un `vfunc_dispose`: GTK lo vuelve a llamar al finalizar, ya en
  // plena recogida de basura, donde GJS no ejecuta JS y lo denuncia con un CRITICAL.
  onCleanup(() => contenido.unparent())
  if (visible) {
    const sincronizarVisibilidad = () => { limite.visible = visible.get() }
    sincronizarVisibilidad()
    onCleanup(visible.subscribe(sincronizarVisibilidad))
  }
  return limite
}

export function SystemStats() {
  const grid = new Gtk.Grid({
    columnHomogeneous: true,
    columnSpacing: 5,
    hexpand: true,
  })
  grid.attach(TarjetaMetrica({
    titulo: "CPU",
    valor: cpuPct(valor => `${valor}%`),
    progreso: cpuPct(valor => valor / 100),
    color: "sf-blue",
  }), 0, 0, 1, 1)
  grid.attach(TarjetaMetrica({
    titulo: "iGPU",
    valor: iGpu(g => g.texto),
    progreso: iGpu(g => g.pct / 100),
    color: "sf-pink",
    visible: iGpu(g => g.visible),
  }), 1, 0, 1, 1)
  grid.attach(TarjetaMetrica({
    titulo: "RAM",
    valor: ramUsed(valor => `${valor}G`),
    progreso: ramPct(valor => valor / 100),
    color: "sf-teal",
  }), 2, 0, 1, 1)
  grid.attach(TarjetaMetrica({
    titulo: tituloDGpu,
    valor: dGpu(g => g.texto),
    progreso: dGpu(g => g.pct / 100),
    color: "sf-pink",
    visible: dGpu(g => g.visible),
  }), 3, 0, 1, 1)
  grid.attach(TarjetaMetrica({
    titulo: "VRAM",
    valor: vram(g => g.texto),
    progreso: vram(g => g.pct / 100),
    color: "sf-amber",
    visible: vram(g => g.visible),
  }), 4, 0, 1, 1)

  return (
    <box
      cssClasses={["sys-strip", "sys-strip-fixed"]}
      hexpand
      heightRequest={ALTURA_FRANJA_SISTEMA}
      visible={activeSection(section => section === "inicio")}
    >
      {grid as unknown as any}
    </box>
  )
}
