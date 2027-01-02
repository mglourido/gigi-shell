// Las métricas de Inicio en Orion: cómo se leen /proc y el sysfs de cada driver de GPU (lo que puede
// cambiar con el kernel) y la regla de no despertar una tarjeta suspendida.
import assert from "node:assert/strict"
import test from "node:test"
import { createState } from "../../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../../_tsx.ts"
import { directorio, ejecutados, ficheros, sistema, turno } from "../../../../../servicios/energia/_falsos.ts"
import { sinRestos } from "../../../../_dobles.ts"

const [visible, ponerVisible] = createState(false)
const [seccion, ponerSeccion] = createState("inicio")
const [tic, ponerTic] = createState(0)
let reloj = 0

let m: any
if (!sinAgs) {
  const { GLib } = await import("../../../../../_tsx.ts")
  GLib.Dir = { open: (r: string) => { const d = directorio(r); return { read_name: () => d.next_file()?.get_name() ?? null, close() {} } } }
  GLib.file_read_link = (r: string) => {
    const v = ficheros.get(r)
    if (v === undefined) throw new Error("no es un enlace")
    return v
  }
  GLib.get_monotonic_time = () => reloj * 1000
  m = await cargarTsx("ags/modulos/orion/components/sections/home/estadisticasSistema.tsx", {
    exportar: ["cpuPct", "ramUsed", "ramPct", "iGpu", "dGpu", "vram", "tituloDGpu"],
    dobles: {
      "ags/modulos/orion/state": { orionVisible: visible, activeSection: seccion },
      "ags/modulos/orion/data/ticInicio": { ticInicio: tic },
    },
  })
}

const PCI = "/sys/bus/pci/devices"
function tarjeta(pci: string, vendor: string, driver: string, extra: Record<string, string> = {}) {
  const r = `${PCI}/${pci}`
  ficheros.set(`${r}/class`, "0x030000\n")
  ficheros.set(`${r}/vendor`, `${vendor}\n`)
  ficheros.set(`${r}/driver`, `../../drivers/${driver}`)
  ficheros.set(`${r}/power/runtime_status`, "active\n")
  for (const [k, v] of Object.entries(extra)) ficheros.set(`${r}/${k}`, v)
  return r
}
function proc(user: number, idle: number) {
  ficheros.set("/proc/stat", `cpu  ${user} 0 0 ${idle} 0 0 0 0 0 0\ncpu0 1 1 1 1\n`)
  ficheros.set("/proc/meminfo",
    "MemTotal:       16777216 kB\nMemFree:         4194304 kB\nBuffers:         1048576 kB\nCached:          3145728 kB\n")
}
const asentar = async () => { for (let i = 0; i < 4; i++) await turno() }
let segundo = 0
async function tictac(ms = 1000) { reloj += ms; ponerTic(++segundo); await asentar() }
/** Cierra y abre Inicio, que vuelve a detectar las GPU. */
async function abrir(preparar: () => void) {
  ponerVisible(false)
  ficheros.clear()
  ejecutados.length = 0
  proc(100, 900)
  preparar()
  ponerVisible(true)
  await asentar()
}

test("la CPU es el delta entre dos lecturas y la RAM descuenta búferes y caché", { skip: sinAgs }, async () => {
  await abrir(() => {})
  assert.equal(m.ramUsed(), "8.0")
  assert.equal(m.ramPct(), 50)
  proc(175, 925)
  await tictac()
  assert.equal(m.cpuPct(), 75)
})

test("sin GPU legible, o sin poder leer /proc, no se enseña nada y no peta", { skip: sinAgs }, async () => {
  await abrir(() => { tarjeta("0000:00:01.0", "0x1234", "bochs-drm") })
  ficheros.delete("/proc/stat")
  ficheros.delete("/proc/meminfo")
  await tictac()
  assert.equal(m.iGpu().visible, false)
  assert.equal(m.dGpu().visible, false)
})

test("i915: uso por residencia en RC6 y frecuencia de la cardN", { skip: sinAgs }, async () => {
  const card = `${PCI}/0000:00:02.0/drm/card1`
  await abrir(() => {
    tarjeta("0000:00:02.0", "0x8086", "i915",
      { "drm/card1/gt/gt0/rc6_residency_ms": "5000", "drm/card1/gt_cur_freq_mhz": "1100\n" })
  })
  assert.deepEqual(m.iGpu(), { visible: true, pct: 0, texto: "0%·1100M" }, "la primera lectura no tiene delta")
  ficheros.set(`${card}/gt/gt0/rc6_residency_ms`, "5700")
  await tictac()
  assert.deepEqual(m.iGpu(), { visible: true, pct: 30, texto: "30%·1100M" })
  ficheros.delete(`${card}/gt/gt0/rc6_residency_ms`)
  await tictac()
  assert.equal(m.iGpu().visible, false)
})

test("xe: residencia de gtidle y frecuencia bajo tile0", { skip: sinAgs }, async () => {
  let r = ""
  await abrir(() => {
    r = tarjeta("0000:00:02.0", "0x8086", "xe",
      { "tile0/gt0/gtidle/idle_residency_ms": "100", "tile0/gt0/freq0/cur_freq": "600" })
  })
  ficheros.set(`${r}/tile0/gt0/gtidle/idle_residency_ms`, "600")
  await tictac()
  assert.deepEqual(m.iGpu(), { visible: true, pct: 50, texto: "50%·600M" })
})

test("amdgpu dedicada: ocupación y VRAM de sysfs, sin lanzar procesos", { skip: sinAgs }, async () => {
  await abrir(() => {
    tarjeta("0000:03:00.0", "0x1002", "amdgpu", {
      gpu_busy_percent: "42\n", mem_info_vram_total: String(8 * 1024 ** 3), mem_info_vram_used: String(2 * 1024 ** 3),
    })
  })
  assert.equal(m.tituloDGpu(), "GPU·AMD")
  assert.deepEqual(m.dGpu(), { visible: true, pct: 42, texto: "42%" })
  assert.deepEqual(m.vram(), { visible: true, pct: 25, texto: "2.0G" })
  assert.deepEqual(ejecutados, [])
})

test("NVIDIA: `nvidia-smi` por su dirección PCI y a un tic de cada dos", { skip: sinAgs }, async () => {
  sistema.responder = () => "37, 2048, 8192\n"
  await abrir(() => { tarjeta("0000:01:00.0", "0x10de", "nvidia") })
  assert.equal(m.tituloDGpu(), "GPU·NV")
  assert.deepEqual(ejecutados, [["nvidia-smi", "-i", "0000:01:00.0",
    "--query-gpu=utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits"]])
  assert.deepEqual(m.dGpu(), { visible: true, pct: 37, texto: "37%" })
  assert.deepEqual(m.vram(), { visible: true, pct: 25, texto: "2.0G" })
  for (let i = 0; i < 4; i++) await tictac()
  assert.equal(ejecutados.length, 3)
  ponerVisible(false)
  ponerVisible(true)
  assert.equal(m.dGpu().visible, true, "al reabrir se conserva lo último mientras `nvidia-smi` responde")
  await asentar()

  sistema.responder = () => "[N/A], [N/A], [N/A]\n"
  await abrir(() => { tarjeta("0000:01:00.0", "0x10de", "nvidia") })
  assert.equal(m.dGpu().visible, false)
  assert.equal(m.vram().visible, false)
  sistema.responder = () => ""
})

test("una tarjeta suspendida ni se lee ni se despierta", { skip: sinAgs }, async () => {
  await abrir(() => {
    const r = tarjeta("0000:01:00.0", "0x10de", "nvidia")
    ficheros.set(`${r}/power/runtime_status`, "suspended\n")
  })
  await tictac()
  await tictac()
  assert.deepEqual(ejecutados, [])
  assert.equal(m.dGpu().visible, false)
})

test("solo sondea con Orion abierto en Inicio", { skip: sinAgs }, async () => {
  await abrir(() => {})
  ponerSeccion("apps")
  proc(900, 1000)
  const antes = m.cpuPct()
  await tictac()
  await tictac()
  assert.equal(m.cpuPct(), antes)
  ponerSeccion("inicio")
  ponerVisible(false)
  proc(2000, 1000)
  await tictac()
  assert.equal(m.cpuPct(), antes)
})

test("las métricas de un monitor que se va no dejan suscripciones", { skip: sinAgs }, () => {
  sinRestos(() => m.SystemStats())
})
