// Franja fija de métricas (CPU / iGPU / RAM / GPU·NVIDIA) al pie de la
// sección Inicio de Orion. Vive en su propio archivo porque el sondeo y el
// widget no comparten nada con la rejilla de apps favoritas de `favoritosFlow.tsx`
// más allá de montarse en la misma sección — ver `../HomeSection.tsx`.

import { Gtk } from "ags/gtk4"
import { execAsync } from "ags/process"
import { ticInicio } from "../../../data/ticInicio"
import { readFile } from "ags/file"
import { createState, type Accessor } from "ags"
import GObject from "gi://GObject"
import GLib from "gi://GLib"
import Pango from "gi://Pango"
import { orionVisible, activeSection } from "../../../state"

// ── State ─────────────────────────────────────────────────────────────────────

const [cpuPct,     setCpuPct]     = createState(0)
const [ramUsed,    setRamUsed]    = createState("0.0")
const [ramPct,     setRamPct]     = createState(0)
// iGPU Intel
const [iGpu,       setIGpu]       = createState({ pct: 0, freq: 0, max: 1300 })
// NVIDIA dGPU (visible siempre que haya una; dormida pinta 0 %, ver updateNvidia)
const [nGpuActive, setNGpuActive] = createState(false)
const [nGpuPct,    setNGpuPct]    = createState(0)
const [nVramUsed,  setNVramUsed]  = createState("0M")
const [nVramPct,   setNVramPct]   = createState(0)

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

// ── iGPU Intel via RC6 residency delta ───────────────────────────────────────
// RC6 is a sleep state: the more time in RC6 → more idle
// delta_rc6_ms / 1000ms = fraction of time idle → GPU usage = 100 - that

// Nodo DRM de la iGPU, resuelto una vez (`null`: no hay i915 con RC6 y no se
// vuelve a buscar). Antes era un `card2` fijo: el número de `cardN` depende del
// orden en que cargan los drivers y cambia entre máquinas (y entre reinicios en
// una híbrida), así que en un portátil donde la Intel es `card1` la tarjeta se
// quedaba en 0 % sin dar ningún error. Se identifica por lo que se va a leer:
// la primera `cardN` con `gt/gt0/rc6_residency_ms`, que solo expone i915.
let rutaIGpu: string | null | undefined

function buscarIGpu(): string | null {
  if (rutaIGpu !== undefined) return rutaIGpu
  rutaIGpu = null
  try {
    const nombres: string[] = []
    const dir = GLib.Dir.open("/sys/class/drm", 0)
    for (let n = dir.read_name(); n !== null; n = dir.read_name()) {
      if (/^card\d+$/.test(n)) nombres.push(n)
    }
    dir.close()
    nombres.sort((a, b) => parseInt(a.slice(4)) - parseInt(b.slice(4)))
    rutaIGpu = nombres
      .map(n => `/sys/class/drm/${n}`)
      .find(ruta => GLib.file_test(`${ruta}/gt/gt0/rc6_residency_ms`, GLib.FileTest.EXISTS)) ?? null
  } catch (_) {}
  return rutaIGpu
}

let prevRc6 = -1

function updateIGpu() {
  const tarjeta = buscarIGpu()
  if (!tarjeta) return
  try {
    const curFreq  = parseInt(readFile(`${tarjeta}/gt_cur_freq_mhz`).trim())
    const maxFreq  = parseInt(readFile(`${tarjeta}/gt_max_freq_mhz`).trim())
    const rc6Ms    = parseInt(readFile(`${tarjeta}/gt/gt0/rc6_residency_ms`).trim())

    let pct = 0
    if (prevRc6 >= 0) {
      const deltaRc6 = rc6Ms - prevRc6
      pct = Math.max(0, Math.min(100, Math.round(100 - (deltaRc6 / 10))))
    }
    prevRc6 = rc6Ms

    setIGpu({ pct, freq: curFreq, max: maxFreq })
  } catch (_) {}
}

// ── NVIDIA dGPU (PRIME) ───────────────────────────────────────────────────────

// Ruta sysfs de la dGPU, resuelta una vez (`null`: no hay NVIDIA y nunca se
// lanza nvidia-smi). Por sysfs y no con lspci, que despierta una GPU en D3cold.
let rutaNvidia: string | null | undefined

function buscarNvidia(): string | null {
  if (rutaNvidia !== undefined) return rutaNvidia
  rutaNvidia = null
  try {
    const dir = GLib.Dir.open("/sys/bus/pci/devices", 0)
    for (let n = dir.read_name(); n !== null; n = dir.read_name()) {
      const ruta = `/sys/bus/pci/devices/${n}`
      try {
        if (readFile(`${ruta}/vendor`).trim() === "0x10de" && readFile(`${ruta}/class`).startsWith("0x03")) {
          rutaNvidia = ruta
          break
        }
      } catch (_) {}
    }
    dir.close()
  } catch (_) {}
  return rutaNvidia
}

// Leer runtime_status no despierta la GPU; nvidia-smi sí, y cada 2 s la tendría
// encendida mientras Inicio esté abierto.
function nvidiaDormida(ruta: string): boolean {
  try { return readFile(`${ruta}/power/runtime_status`).trim() === "suspended" } catch (_) { return false }
}

// Con NVIDIA presente las tarjetas se ven siempre. Dormida = sin uso: se pinta
// 0 % sin preguntar a nvidia-smi, que la sacaría de D3cold para decir lo mismo.
// Solo se ocultan si no hay NVIDIA o si nvidia-smi falla (driver ausente o roto).
async function updateNvidia() {
  const ruta = buscarNvidia()
  if (!ruta) {
    setNGpuActive(false)
    return
  }
  if (nvidiaDormida(ruta)) {
    setNGpuActive(true)
    setNGpuPct(0)
    setNVramUsed("0M")
    setNVramPct(0)
    return
  }
  try {
    const out = await execAsync([
      "nvidia-smi", "-i", ruta.slice(ruta.lastIndexOf("/") + 1),
      "--query-gpu=utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits",
    ])
    const [gpu, vramMb, vramTotal] = out.trim().split(", ").map(s => parseFloat(s.trim()))
    if (![gpu, vramMb, vramTotal].every(Number.isFinite)) throw new Error(out)
    setNGpuActive(true)
    setNGpuPct(Math.round(gpu))
    setNVramUsed(vramMb >= 1024 ? `${(vramMb / 1024).toFixed(1)}G` : `${Math.round(vramMb)}M`)
    setNVramPct(Math.round((vramMb / vramTotal) * 100))
  } catch (_) {
    setNGpuActive(false)
  }
}

// ── Polling ───────────────────────────────────────────────────────────────────
// Las stats (CPU/RAM/GPU) sólo se ven en la sección de inicio de Orion. Para no
// consumir en reposo, el poll sólo corre mientras Orion está visible Y en
// "inicio"; se para al cerrar o al cambiar de sección. En reposo el consumo es
// cero.

let _sondeando = false

// CPU/RAM/iGPU son lecturas de sysfs (micras); nvidia-smi es un spawn de
// proceso real (~lo más caro de este módulo con diferencia). Van a tics
// distintos: CPU/RAM/iGPU cada 1000ms para que la franja se sienta fluida,
// nvidia-smi cada 2000ms (mitad de spawns) porque un uso de dGPU no cambia
// tan rápido como para necesitar la misma cadencia.
let _nvidiaTick = false

function tick() {
  updateCpu()
  updateRam()
  updateIGpu()
  _nvidiaTick = !_nvidiaTick
  if (_nvidiaTick) updateNvidia()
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
  prevRc6 = -1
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
  titulo: string
  valor: Accessor<string>
  progreso: Accessor<number>
  color: string
  visible?: Accessor<boolean>
}

const ANCHO_TARJETA_METRICA = 120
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
        return [ANCHO_TARJETA_METRICA, ANCHO_TARJETA_METRICA, -1, -1]
      }
      return this.contenido?.measure(Gtk.Orientation.VERTICAL, -1) ?? [0, 0, -1, -1]
    }

    vfunc_size_allocate(width: number, height: number, baseline: number) {
      this.contenido?.allocate(width, height, baseline, null)
    }

    vfunc_dispose() {
      this.contenido?.unparent()
      this.contenido = null
      super.vfunc_dispose()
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
  if (visible) {
    const sincronizarVisibilidad = () => { limite.visible = visible.get() }
    sincronizarVisibilidad()
    visible.subscribe(sincronizarVisibilidad)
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
    valor: iGpu(valor => `${valor.pct}%·${valor.freq}M`),
    progreso: iGpu(valor => valor.pct / 100),
    color: "sf-pink",
  }), 1, 0, 1, 1)
  grid.attach(TarjetaMetrica({
    titulo: "RAM",
    valor: ramUsed(valor => `${valor}G`),
    progreso: ramPct(valor => valor / 100),
    color: "sf-teal",
  }), 2, 0, 1, 1)
  grid.attach(TarjetaMetrica({
    titulo: "GPU·NV",
    valor: nGpuPct(valor => `${valor}%`),
    progreso: nGpuPct(valor => valor / 100),
    color: "sf-pink",
    visible: nGpuActive(valor => valor),
  }), 3, 0, 1, 1)
  grid.attach(TarjetaMetrica({
    titulo: "VRAM·NV",
    valor: nVramUsed(valor => valor),
    progreso: nVramPct(valor => valor / 100),
    color: "sf-amber",
    visible: nGpuActive(valor => valor),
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
