import { Gtk } from "ags/gtk4"
import { decimal, fromKiB, leerSincrono, MARCADORES, type Sondeo } from "../../../servicios/sistema/informacionLinux"
export { leerCache, guardarCache, sondear } from "../../../servicios/sistema/informacionLinux"
export type { Sondeo } from "../../../servicios/sistema/informacionLinux"
import textos from "../../../textos/ajustes/sistema.json" with { type: "json" }
import { formatearTexto } from "../../../textos/formatear"
import {
  bitsPorCanal,
  diagonalPulgadas,
  identidadMonitor,
  parsearMonitores,
} from "./monitores"

export interface InfoItem { label: string; value: string }
export interface InfoGroup { title: string; icon: string; items: InfoItem[] }
export interface SystemSnapshot { groups: InfoGroup[] }

function firstLine(value: string): string {
  return value.split("\n").find(Boolean)?.trim() ?? ""
}

function add(items: InfoItem[], label: string, value: string) {
  const clean = value.trim()
  if (clean && !MARCADORES.has(clean.toLowerCase())) items.push({ label, value: clean })
}

function join(...parts: string[]): string {
  return parts.filter(Boolean).join(" · ")
}

// ─── parseo de los sondeos ───────────────────────────────────────────────────

interface PciDevice { clase: string; nombre: string; driver: string; modules: string }

/** Trocea `lspci -Dk`: una línea sin sangrar abre dispositivo, las sangradas son sus detalles. */
function parsePci(raw: string): PciDevice[] {
  const devices: PciDevice[] = []
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue
    if (!/^\s/.test(line)) {
      const m = line.match(/^\S+\s+([^:]+):\s*(.+)$/)
      // El "(rev a1)" de la cola es número de revisión del silicio: alarga
      // mucho la fila y no le dice nada a quien mira sus componentes.
      if (m) devices.push({
        clase: m[1].trim(),
        nombre: m[2].trim().replace(/\s*\(rev [0-9a-f]+\)\s*$/i, ""),
        driver: "", modules: "",
      })
      continue
    }
    const dev = devices[devices.length - 1]
    if (!dev) continue
    const detail = line.trim()
    if (detail.startsWith("Kernel driver in use:")) dev.driver = detail.split(":").slice(1).join(":").trim()
    if (detail.startsWith("Kernel modules:")) dev.modules = detail.split(":").slice(1).join(":").trim()
  }
  return devices
}

/** `clave|valor` por línea, tal y como los dejan los `sed` de SONDEOS. */
function pairs(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of raw.split("\n")) {
    const pos = line.indexOf("|")
    if (pos > 0 && !(line.slice(0, pos) in out)) out[line.slice(0, pos)] = line.slice(pos + 1).trim()
  }
  return out
}

const BUSES: Record<string, string> = { nvme: "NVMe", sata: "SATA", usb: "USB", ata: "ATA", scsi: "SCSI", mmc: "MMC" }

function parseDisks(raw: string): { nombre: string; texto: string }[] {
  return raw.split("\n").filter(line => line.includes("NAME=")).map(line => {
    const campos: Record<string, string> = {}
    for (const m of line.matchAll(/(\w+)="([^"]*)"/g)) campos[m[1]] = m[2]
    const size = fromKiB(Math.round(Number(campos.SIZE ?? 0) / 1024))
    if (!size) return { nombre: "", texto: "" }
    const bus = campos.TRAN ? (BUSES[campos.TRAN.toLowerCase()] ?? campos.TRAN.toUpperCase()) : ""
    const tipo = join(bus, campos.ROTA === "1" ? textos.etiquetas.hdd : textos.etiquetas.ssd,
      campos.RM === "1" ? textos.etiquetas.extraible : "")
    const extra = join(campos.REV ? formatearTexto(textos.etiquetas.firmwareDisco, { version: campos.REV }) : "",
      `/dev/${campos.NAME}`)
    return {
      nombre: campos.NAME ?? "",
      texto: join(`${campos.MODEL || campos.NAME} — ${size}${tipo ? ` (${tipo})` : ""}`, extra),
    }
  }).filter(d => d.texto)
}

function addNumbered(items: InfoItem[], label: string, values: string[]) {
  values.forEach((value, index) => add(items, values.length > 1
    ? formatearTexto(textos.etiquetas.elementoNumerado, { etiqueta: label, numero: index + 1 })
    : label, value))
}

function etiquetaMonitor(etiqueta: string, indice: number, total: number): string {
  return total > 1
    ? formatearTexto(textos.etiquetas.elementoNumerado, { etiqueta, numero: indice + 1 })
    : etiqueta
}

/**
 * Cada salida forma una ficha de filas consecutivas. No se consulta el EDID por
 * separado: Hyprland ya publica fabricante, modelo y milímetros físicos, así
 * que reutilizar su único sondeo conserva el coste actual de la sección.
 */
function construirMonitores(raw: string): InfoItem[] {
  const detectados = parsearMonitores(raw)
  const items: InfoItem[] = []

  detectados.forEach((monitor, indice) => {
    const etiqueta = (texto: string) => etiquetaMonitor(texto, indice, detectados.length)
    const resolucion = monitor.ancho && monitor.alto ? `${monitor.ancho}×${monitor.alto}` : ""
    const frecuencia = monitor.frecuencia
      ? formatearTexto(textos.etiquetas.hercios, { frecuencia: decimal(monitor.frecuencia) })
      : ""
    const diagonal = diagonalPulgadas(monitor)
    const tamano = monitor.anchoFisico && monitor.altoFisico
      ? formatearTexto(textos.etiquetas.tamanoMonitor, {
          ancho: monitor.anchoFisico,
          alto: monitor.altoFisico,
          diagonal: diagonal ? decimal(diagonal) : "",
        })
      : ""
    const profundidad = bitsPorCanal(monitor.formatoColor)
    const color = join(
      profundidad ? formatearTexto(textos.etiquetas.bitsPorCanal, { bits: profundidad }) : "",
      monitor.formatoColor,
    )

    add(items, etiqueta(textos.etiquetas.monitor), identidadMonitor(monitor))
    add(items, etiqueta(textos.etiquetas.conector), monitor.conector)
    add(items, etiqueta(textos.etiquetas.resolucionFrecuencia), join(resolucion, frecuencia))
    add(items, etiqueta(textos.etiquetas.tamanoFisico), tamano)
    add(items, etiqueta(textos.etiquetas.escalaMonitor), monitor.escala
      ? formatearTexto(textos.etiquetas.escalaMonitorValor, {
          factor: decimal(monitor.escala),
          porcentaje: decimal(monitor.escala * 100, 0),
        })
      : "")
    add(items, etiqueta(textos.etiquetas.profundidadFormato), color)
  })

  return items
}

// ─── construcción de la vista ────────────────────────────────────────────────

export function construir(probe: Sondeo | null): SystemSnapshot {
  const s = leerSincrono()
  const p = probe ?? {}
  const pci = parsePci(p.pci ?? "")
  const gl = pairs(p.gl ?? "")
  const vk = pairs(p.vulkan ?? "")
  const [nvDriver, nvVram] = (p.nvidia ?? "").split(",").map(v => v.trim())

  const sistema: InfoItem[] = []
  add(sistema, textos.etiquetas.sistemaOperativo, s.os.PRETTY_NAME || s.os.NAME || "")
  add(sistema, textos.etiquetas.kernelArquitectura, join(s.kernel, p.arch ?? ""))
  add(sistema, textos.etiquetas.modeloEquipo, s.product)
  add(sistema, textos.etiquetas.nombreEquipo, s.hostname)
  add(sistema, textos.etiquetas.tiempoEncendido, s.uptime)
  add(sistema, textos.etiquetas.paquetes, p.packages
    ? join(formatearTexto(textos.etiquetas.paquetesInstalados, { numero: p.packages }),
      p.lastUpgrade ? formatearTexto(textos.etiquetas.ultimaActualizacion, { fecha: p.lastUpgrade }) : "")
    : "")
  if (p.virt && p.virt !== "none") add(sistema, textos.etiquetas.virtualizacion, p.virt)

  const procesador: InfoItem[] = []
  add(procesador, textos.etiquetas.modelo, s.cpuModel)
  add(procesador, textos.etiquetas.nucleos, s.cores && s.threads
    ? formatearTexto(textos.etiquetas.nucleosHilos, { nucleos: s.cores, hilos: s.threads }) : "")
  add(procesador, textos.etiquetas.frecuencias, s.freq.max
    ? formatearTexto(textos.etiquetas.frecuenciasValor, { min: s.freq.min || "?", base: s.freq.base || "?", max: s.freq.max })
      .replace(/ · base \?/, "").replace(/^mín\. \? · /, "")
    : "")
  add(procesador, textos.etiquetas.frecuenciaActual, s.freq.media
    ? formatearTexto(textos.etiquetas.frecuenciaActualValor, { media: s.freq.media, maxima: s.freq.maxima }) : "")
  add(procesador, textos.etiquetas.escaladoFrecuencia, join(s.freq.driver, s.governor,
    s.freq.epp ? formatearTexto(textos.etiquetas.perfilEnergia, { perfil: s.freq.epp }) : ""))
  add(procesador, textos.etiquetas.cache, s.cache)

  const memoria: InfoItem[] = []
  // Con datos DMI la velocidad sale por módulo; la de EDAC solo si no los hay.
  add(memoria, textos.etiquetas.memoria, join(fromKiB(s.memTotal), s.ram.modulos.length ? "" : s.memSpeed))
  addNumbered(memoria, textos.etiquetas.moduloRam, s.ram.modulos.map(m => join(
    [m.fabricante, m.referencia].filter(Boolean).join(" "),
    fromKiB(m.tamano / 1024), m.tipo, m.velocidad, m.formato, m.voltaje, m.ranura)))
  if (s.ram.ranuras) add(memoria, textos.etiquetas.ranurasRam, formatearTexto(textos.etiquetas.ranurasRamValor, {
    usadas: s.ram.modulos.length, total: s.ram.ranuras,
    maximo: fromKiB(s.ram.maximo / 1024) || "?",
  }))
  add(memoria, textos.etiquetas.intercambio, fromKiB(s.swapTotal))
  const discos = parseDisks(p.disks ?? "")
  const principal = discos.find(d => d.nombre === p.rootDisk)
  if (principal) add(memoria, textos.etiquetas.discoPrincipal, principal.texto)
  if (s.raiz.total) add(memoria, textos.etiquetas.espacioSistema, formatearTexto(textos.etiquetas.espacioSistemaValor, {
    libre: fromKiB(Math.round(s.raiz.libre / 1024)),
    total: fromKiB(Math.round(s.raiz.total / 1024)),
    uso: Math.round((1 - s.raiz.libre / s.raiz.total) * 100),
  }))
  addNumbered(memoria, principal ? textos.etiquetas.discoSecundario : textos.etiquetas.almacenamiento,
    discos.filter(d => d !== principal).map(d => d.texto))

  const placa: InfoItem[] = []
  add(placa, textos.etiquetas.placaBase, s.board)
  add(placa, textos.etiquetas.firmware, join(s.bios, s.biosDate))
  add(placa, textos.etiquetas.modoArranque, s.firmware)

  const graficos: InfoItem[] = []
  const gpus = pci.filter(d => /VGA compatible controller|3D controller|Display controller/i.test(d.clase))
  gpus.forEach((gpu, index) => {
    const numero = { numero: index + 1 }
    const etiquetaGpu = gpus.length > 1 ? formatearTexto(textos.etiquetas.gpuNumerada, numero) : textos.etiquetas.gpu
    const etiquetaCtrl = gpus.length > 1 ? formatearTexto(textos.etiquetas.controladorNumerado, numero) : textos.etiquetas.controlador
    const esNvidia = gpu.driver === "nvidia"
    const modulos = gpu.modules && gpu.modules !== gpu.driver
      ? formatearTexto(textos.etiquetas.modulos, { modulos: gpu.modules }) : ""
    add(graficos, etiquetaGpu, join(gpu.nombre, esNvidia && nvVram ? nvVram.replace("MiB", "MiB VRAM") : ""))
    add(graficos, etiquetaCtrl, join(gpu.driver, esNvidia ? nvDriver : "", modulos))
  })
  add(graficos, textos.etiquetas.renderizadorOpenGl, gl["renderer string"] ?? "")
  add(graficos, textos.etiquetas.versionOpenGl, (gl["version string"] ?? "").split(" ")[0] ?? "")
  add(graficos, textos.etiquetas.vulkan, join(
    vk.apiVersion ? formatearTexto(textos.etiquetas.vulkanApi, { version: vk.apiVersion }) : "",
    join(vk.driverName ?? "", vk.driverInfo ?? "")))

  const monitores = construirMonitores(p.monitors ?? "")

  let hyprland = ""
  try {
    const h = JSON.parse(p.hypr ?? "")
    hyprland = join(h.tag || h.version, h.commit ? `(${String(h.commit).slice(0, 8)})` : "").replace(" · ", " ")
  } catch (_) { hyprland = firstLine(p.hypr ?? "") }

  const entorno: InfoItem[] = []
  add(entorno, textos.etiquetas.compositor, hyprland ? `Hyprland ${hyprland}` : "Hyprland")
  add(entorno, textos.etiquetas.sesion, join(s.sessionType, s.desktop))
  add(entorno, textos.etiquetas.ags, firstLine(p.ags ?? "").replace(/^ags version /i, ""))
  const [astalVer, astalPkg] = (p.astal ?? "").split("|")
  add(entorno, textos.etiquetas.astal, join(astalVer ?? "", astalPkg ? `(${astalPkg})` : "").replace(" · ", " "))
  add(entorno, textos.etiquetas.gtk, `${Gtk.get_major_version()}.${Gtk.get_minor_version()}.${Gtk.get_micro_version()}`)

  const dispositivos: InfoItem[] = []
  addNumbered(dispositivos, textos.etiquetas.redPci,
    pci.filter(d => /Ethernet controller|Network controller/i.test(d.clase)).map(d => join(d.nombre, d.driver)))
  addNumbered(dispositivos, textos.etiquetas.audioPci,
    pci.filter(d => /^Audio device/i.test(d.clase)).map(d => join(d.nombre, d.driver)))

  return {
    groups: [
      { title: textos.grupos.sistema, icon: "󰍹", items: sistema },
      { title: textos.grupos.entorno, icon: "󰖯", items: entorno },
      { title: textos.grupos.procesador, icon: "󰻠", items: procesador },
      { title: textos.grupos.memoria, icon: "󰍛", items: memoria },
      { title: textos.grupos.placaBase, icon: "󰘚", items: placa },
      { title: textos.grupos.graficos, icon: "󰢮", items: graficos },
      { title: textos.grupos.monitores, icon: "󰍹", items: monitores },
      { title: textos.grupos.controladoresPci, icon: "󰓢", items: dispositivos },
    ].filter(group => group.items.length),
  }
}
