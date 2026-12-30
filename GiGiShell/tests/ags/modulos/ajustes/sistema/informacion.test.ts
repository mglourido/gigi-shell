// Ajustes > Sistema: interpretación de /proc, /sys, udev y la salida de lspci, lsblk, hyprctl...
// Todo lo que cambia con el kernel o los paquetes y que, si cambia de formato, deja huecos mudos.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { ejecutados, execAsync, ficheros, GLib, simular, sistema } from "../../../servicios/energia/_falsos.ts"

let raiz: [number, number] | null = [500 * 2 ** 30, 125 * 2 ** 30]
/** Un directorio es cualquier prefijo de las rutas que hay en `ficheros`. */
const hijos = (dir: string) => [...new Set([...ficheros.keys()].filter((r) => r.startsWith(`${dir}/`))
  .map((r) => r.slice(dir.length + 1).split("/")[0]))]
simular({
  "gi://GLib": { default: {
    ...GLib, get_user_cache_dir: () => "/falso/cache", build_filenamev: (p: string[]) => p.join("/"),
    get_host_name: () => "equipo-falso", getenv: () => null, FileTest: { IS_DIR: 1 },
    file_test: (r: string) => [...ficheros.keys()].some((k) => k.startsWith(`${r}/`)),
  } },
  "gi://Gio": { default: {
    FileQueryInfoFlags: { NONE: 0 },
    File: { new_for_path: (ruta: string) => ({
      enumerate_children: () => {
        const nombres = hijos(ruta); let i = 0
        return { next_file: () => { const n = nombres[i++]; return n ? { get_name: () => n } : null }, close: () => {} }
      },
      query_filesystem_info: () => {
        if (!raiz) throw new Error("sin datos")
        return { get_attribute_uint64: (a: string) => raiz![a.endsWith("size") ? 0 : 1] }
      },
    }) },
  } },
  "ags/gtk4": { Gtk: { get_major_version: () => 4, get_minor_version: () => 99, get_micro_version: () => 1 } },
  "ags/process": { execAsync },
})
const m = await import("../../../../../ags/modulos/ajustes/sistema/informacion.ts")
const CACHE = "/falso/cache/gigishell/sysinfo.json"
const F = (r: string, c: string) => ficheros.set(r, c)
beforeEach(() => { ficheros.clear(); ejecutados.length = 0; raiz = [500 * 2 ** 30, 125 * 2 ** 30]; sistema.responder = () => "" })

function equipo() {
  F("/etc/os-release", 'NAME=Distro\nPRETTY_NAME="Distro Falsa"\n')
  F("/proc/cpuinfo", "model name\t: CPU Inventada 9000\nsiblings\t: 16\ncpu cores\t: 8\n")
  F("/proc/meminfo", "MemTotal:       16777216 kB\nSwapTotal:       2097152 kB\n")
  F("/proc/uptime", "183900.5 1.0\n")
  F("/proc/sys/kernel/osrelease", "9.9.9-falso\n")
  const cpu = "/sys/devices/system/cpu"
  for (const n of [0, 1]) {
    F(`${cpu}/cpu${n}/cpufreq/scaling_cur_freq`, n ? "3330000" : "1110000")
    for (const [i, level, id, size] of [[0, 1, n, "32K"], [1, 3, 0, "8M"]] as const) {
      F(`${cpu}/cpu${n}/cache/index${i}/level`, String(level))
      F(`${cpu}/cpu${n}/cache/index${i}/type`, "Data")
      F(`${cpu}/cpu${n}/cache/index${i}/id`, String(id))
      F(`${cpu}/cpu${n}/cache/index${i}/size`, size)
    }
  }
  F(`${cpu}/cpu0/cpufreq/cpuinfo_max_freq`, "4550000")
  F(`${cpu}/cpu0/cpufreq/cpuinfo_min_freq`, "410000")
  F(`${cpu}/cpu0/cpufreq/scaling_driver`, "driver-falso")
  F(`${cpu}/cpu0/cpufreq/scaling_governor`, "powersave")
  F("/sys/devices/virtual/dmi/id/sys_vendor", "Marca")
  F("/sys/devices/virtual/dmi/id/product_name", "Modelo X")
  F("/sys/devices/virtual/dmi/id/board_vendor", "To Be Filled By O.E.M.")
  F("/sys/devices/virtual/dmi/id/board_name", "Placa 1")
  F("/sys/firmware/efi/x", "")
  F("/run/udev/data/+dmi:id", ["E:MEMORY_ARRAY_NUM_DEVICES=2", "E:MEMORY_ARRAY_MAX_CAPACITY=68719476736",
    "E:MEMORY_DEVICE_0_SIZE=17179869184", "E:MEMORY_DEVICE_0_MANUFACTURER=Ramco",
    "E:MEMORY_DEVICE_0_PART_NUMBER=Unknown", "E:MEMORY_DEVICE_0_TYPE=DDR9",
    "E:MEMORY_DEVICE_0_CONFIGURED_SPEED_MTS=5600", "E:MEMORY_DEVICE_0_CONFIGURED_VOLTAGE=1.1"].join("\n"))
}
const SONDA = {
  arch: "x86_64", virt: "none", packages: "1234", lastUpgrade: "2026-01-02 03:04",
  pci: [
    "00:02.0 VGA compatible controller: Acme iGPU (rev 0c)", "\tKernel driver in use: acmedrm", "\tKernel modules: acmedrm",
    "01:00.0 3D controller: NVIDIA Falsa", "\tKernel driver in use: nvidia", "\tKernel modules: nouveau, nvidia",
    "02:00.0 Network controller: Wifi Falso", "\tKernel driver in use: wfalso",
    "03:00.0 Audio device: Sonido Falso",
  ].join("\n"),
  nvidia: "555.1, 8192 MiB",
  gl: "renderer string|Render Falso\nversion string|4.6 (Core) Mesa\nrenderer string|segundo",
  vulkan: "apiVersion|1.9.9\ndriverName|drv\ndriverInfo|info",
  disks: 'NAME="nvme0n1" MODEL="Disco A" SIZE="1099511627776" TRAN="nvme" ROTA="0" REV="1.0" RM="0"\n'
    + 'NAME="sda" MODEL="" SIZE="2000000000000" TRAN="usb" ROTA="1" REV="" RM="1"\n'
    + 'NAME="sdb" MODEL="Lector" SIZE="0" TRAN="usb" ROTA="0" REV="" RM="1"',
  rootDisk: "nvme0n1", astal: "4.0.0|0.1-1", ags: "ags version 3.0.0\notra",
  hypr: JSON.stringify({ tag: "v9.9", commit: "abcdef0123456789" }),
  monitors: JSON.stringify([{ name: "eDP-9", make: "Pantallas", model: "P1", width: 2560, height: 1600,
    physicalWidth: 300, physicalHeight: 190, refreshRate: 164.96, scale: 1.25, currentFormat: "XRGB2101010" }]),
}
const grupos = (s: any) => Object.fromEntries(s.groups.map((g: any) => [g.title,
  Object.fromEntries(g.items.map((i: any) => [i.label, i.value]))]))

test("un equipo completo", () => {
  equipo()
  const g = grupos(m.construir(SONDA))
  assert.deepEqual(g.Sistema, {
    "Sistema operativo": "Distro Falsa", "Kernel y arquitectura": "9.9.9-falso · x86_64",
    "Modelo del equipo": "Marca Modelo X", "Nombre del equipo": "equipo-falso",
    "Tiempo encendido": "2 d 3 h 5 min", "Paquetes": "1234 instalados · última actualización: 2026-01-02 03:04",
  })
  assert.deepEqual(g.Procesador, {
    "Modelo": "CPU Inventada 9000", "Núcleos": "8 núcleos · 16 hilos", "Frecuencias": "mín. 0,41 GHz · máx. 4,55 GHz",
    "Frecuencia actual": "2,22 GHz de media · 3,33 GHz el núcleo más rápido", "Escalado": "driver-falso · powersave",
    "Caché": "L1 64 KiB · L3 8,00 MiB",
  })
  assert.deepEqual(g["Memoria y almacenamiento"], {
    "Memoria": "16,00 GiB", "Módulo de RAM": "Ramco · 16,00 GiB · DDR9 · 5600 MT/s · 1,10 V",
    "Ranuras de RAM": "1 de 2 ocupadas · máx. 64,00 GiB", "Intercambio": "2,00 GiB",
    "Disco del sistema": "Disco A — 1024,00 GiB (NVMe · SSD) · firmware 1.0 · /dev/nvme0n1",
    "Espacio del sistema": "125,00 GiB libres de 500,00 GiB (75 % usado)",
    "Disco secundario": "sda — 1862,65 GiB (USB · HDD · extraíble) · /dev/sda",
  })
  assert.deepEqual(g["Placa base y firmware"], { "Placa base": "Placa 1", "Modo de arranque": "UEFI" })
  assert.deepEqual(g["Gráficos y controladores"], {
    "GPU 1": "Acme iGPU", "Controlador 1": "acmedrm", "GPU 2": "NVIDIA Falsa · 8192 MiB VRAM",
    "Controlador 2": "nvidia · 555.1 · módulos: nouveau, nvidia", "Renderizador OpenGL": "Render Falso",
    "Versión OpenGL": "4.6", "Vulkan": "API 1.9.9 · drv · info",
  })
  assert.deepEqual(g["Entorno gráfico"], {
    "Compositor": "Hyprland v9.9 (abcdef01)", "Sesión": "Wayland · Hyprland", "AGS": "3.0.0",
    "Astal": "4.0.0 (0.1-1)", "GTK": "4.99.1",
  })
  assert.deepEqual(g.Monitores, {
    "Monitor": "Pantallas P1", "Conector": "eDP-9", "Resolución y frecuencia": "2560×1600 · 164,96 Hz",
    "Tamaño físico": "300 × 190 mm · 13,98″", "Escala": "1,25× · 125 %",
    "Profundidad y formato": "10 bits por canal · XRGB2101010",
  })
  assert.deepEqual(g["Controladores PCI"], { "Red (PCI)": "Wifi Falso · wfalso", "Audio (PCI)": "Sonido Falso" })
})

test("sin nada legible ni sondeos no falla y no inventa filas", () => {
  raiz = null
  const g = grupos(m.construir(null))
  assert.deepEqual(Object.keys(g), ["Sistema", "Entorno gráfico", "Placa base y firmware"])
  assert.deepEqual(g["Placa base y firmware"], { "Modo de arranque": "BIOS" })
  assert.equal(g["Entorno gráfico"].Compositor, "Hyprland")
})

test("la caché solo vale si es legible y de esta versión", () => {
  assert.equal(m.leerCache(), null)
  for (const c of ["{", '{"__version":"0"}', "null"]) { F(CACHE, c); assert.equal(m.leerCache(), null) }
  m.guardarCache({ __version: "1", arch: "a" })
  assert.deepEqual(m.leerCache(), { __version: "1", arch: "a" })
})

test("sondear no despierta una GPU suspendida si ya hay datos guardados", async () => {
  F(CACHE, JSON.stringify({ __version: "1", pci: "guardado", vulkan: "v", nvidia: "n" }))
  const gpu = "/sys/bus/pci/devices/0000:01:00.0"
  F(`${gpu}/class`, "0x030200"); F(`${gpu}/power/runtime_status`, "suspended")
  sistema.responder = (a) => (a[2] === "uname -m" ? " x86_64\n" : "")
  const dormida = await m.sondear()
  assert.deepEqual([dormida.pci, dormida.vulkan, dormida.nvidia, dormida.arch, dormida.__version],
    ["guardado", "v", "n", "x86_64", "1"])
  assert.equal(ejecutados.some((a) => /lspci|vulkaninfo|nvidia-smi/.test(a[2])), false)

  F(`${gpu}/power/runtime_status`, "active")
  ejecutados.length = 0
  await m.sondear()
  assert.equal(ejecutados.filter((a) => /lspci|vulkaninfo|nvidia-smi/.test(a[2])).length, 3)
})

test("una caché parcialmente incompatible sigue mostrando los sondeos legibles", () => {
  F(CACHE, JSON.stringify({ __version: "1", hypr: { version: 1 }, ags: "ags version 3", monitors: null }))
  const previo = m.leerCache()
  assert.deepEqual(previo, { __version: "1", ags: "ags version 3" })
  assert.ok(m.construir(previo).groups.flatMap((grupo) => grupo.items).some((item) => item.value === "3"))
})
