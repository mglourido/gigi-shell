// Ajustes > Sistema con este equipo de verdad: los sondeos se ejecutan (solo consultas) y la ficha
// se construye con el /proc, /sys y udev reales. Un formato nuevo de lspci, lsblk, glxinfo o
// vulkaninfo no da error: la fila desaparece. Con una GPU dormida no se la despierta.
import { test, type TestContext } from "node:test"
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, statfsSync, statSync } from "node:fs"
import { hostname } from "node:os"
import textos from "../../ags/textos/ajustes/sistema.json" with { type: "json" }
import { simular } from "../ags/servicios/energia/_falsos.ts"

const rompe = "Rompería: ags/modulos/ajustes/sistema/informacion.ts"
const leer = (r: string) => { try { return readFileSync(r, "utf8").trim() } catch { return "" } }
const PCI = "/sys/bus/pci/devices"
const pantallas = existsSync(PCI) ? readdirSync(PCI).filter((d) => leer(`${PCI}/${d}/class`).startsWith("0x03")) : []
const dormida = pantallas.some((d) => leer(`${PCI}/${d}/power/runtime_status`) === "suspended")
const hay = (programa: string) => spawnSync("sh", ["-c", `command -v ${programa}`]).status === 0
const lanzados: string[] = []

simular({
  "gi://GLib": { default: {
    FileTest: { IS_DIR: 1 }, get_user_cache_dir: () => "/no-existe", build_filenamev: (p: string[]) => p.join("/"),
    get_host_name: () => hostname(), getenv: (v: string) => process.env[v] ?? null,
    file_get_contents: (r: string) => [true, readFileSync(r)],
    file_test: (r: string) => { try { return statSync(r).isDirectory() } catch { return false } },
  } },
  "gi://Gio": { default: {
    FileQueryInfoFlags: { NONE: 0 },
    File: { new_for_path: (ruta: string) => ({
      enumerate_children: () => {
        const nombres = readdirSync(ruta); let i = 0
        return { next_file: () => { const n = nombres[i++]; return n ? { get_name: () => n } : null }, close: () => {} }
      },
      query_filesystem_info: () => {
        const s = statfsSync(ruta)
        return { get_attribute_uint64: (a: string) => s.bsize * (a.endsWith("size") ? s.blocks : s.bfree) }
      },
    }) },
  } },
  "ags/gtk4": { Gtk: { get_major_version: () => 4, get_minor_version: () => 0, get_micro_version: () => 0 } },
  "ags/process": { execAsync: async ([programa, opcion, guion]: string[]) => {
    assert.deepEqual([programa, opcion], ["bash", "-c"], "orden inesperada: no se ejecuta")
    if (dormida && /^\(?(lspci|vulkaninfo|nvidia-smi|glxinfo)/.test(guion)) return ""
    lanzados.push(guion)
    return execFileSync("bash", ["-c", guion], { encoding: "utf8", timeout: 20000, stdio: ["ignore", "pipe", "ignore"] })
  } },
})
const m = await import("../../ags/modulos/ajustes/sistema/informacion.ts")
const sondeo = await m.sondear()
const ficha = m.construir(sondeo)
const filas = (grupo: string): { label: string; value: string }[] => ficha.groups.find((g: any) => g.title === grupo)?.items ?? []
const valor = (grupo: string, etiqueta: string) => filas(grupo).find((f) => f.label.startsWith(etiqueta))?.value ?? ""
const { grupos, etiquetas } = textos

test("equipo, procesador, memoria y placa salen de este /proc y /sys", () => {
  assert.ok(valor(grupos.sistema, etiquetas.kernelArquitectura).startsWith(leer("/proc/sys/kernel/osrelease")), rompe)
  for (const [grupo, etiqueta] of [[grupos.sistema, etiquetas.sistemaOperativo], [grupos.procesador, etiquetas.modelo],
    [grupos.procesador, etiquetas.nucleos], [grupos.procesador, etiquetas.cache], [grupos.memoria, etiquetas.memoria],
    [grupos.memoria, etiquetas.espacioSistema], [grupos.placaBase, etiquetas.modoArranque]]) {
    assert.ok(valor(grupo, etiqueta), `falta «${etiqueta}». ${rompe}`)
  }
})

test("los paquetes instalados se cuentan", (t: TestContext) => {
  if (!hay("pacman")) return t.skip("sin pacman")
  assert.ok(Number(sondeo.packages) > 100, `pacman -Qq ya no se cuenta: ${sondeo.packages}. ${rompe}`)
  if (leer("/var/log/pacman.log").includes("starting full system upgrade")) {
    assert.match(sondeo.lastUpgrade, /^\d{4}-\d\d-\d\d \d\d:\d\d/, `cambió la marca de pacman.log. ${rompe}`)
  }
})

test("los discos se leen y se sabe cuál aloja el sistema", (t: TestContext) => {
  const fuente = spawnSync("findmnt", ["-no", "SOURCE", "/"], { encoding: "utf8" }).stdout ?? ""
  if (!fuente.startsWith("/dev/")) return t.skip("la raíz no está en un disco")
  assert.ok(valor(grupos.memoria, etiquetas.discoPrincipal), `sin disco del sistema con lsblk/findmnt. ${rompe}`)
})

test("cada gráfica del bus sale en la ficha con su controlador", (t: TestContext) => {
  if (!pantallas.length) return t.skip("sin gráfica en el bus PCI")
  if (dormida) return t.skip("hay una GPU dormida y no se despierta")
  assert.equal(filas(grupos.graficos).filter((f) => f.label.startsWith(etiquetas.gpu)).length, pantallas.length,
    `lspci -Dk ya no se interpreta. ${rompe}`)
  assert.ok(valor(grupos.graficos, etiquetas.controlador), rompe)
})

test("OpenGL, Vulkan, compositor y AGS dicen su versión", (t: TestContext) => {
  if (!process.env.WAYLAND_DISPLAY) return t.skip("sin sesión gráfica")
  if ((hay("glxinfo") || hay("eglinfo")) && !dormida) assert.ok(valor(grupos.graficos, etiquetas.renderizadorOpenGl), `cambió la salida de glxinfo/eglinfo. ${rompe}`)
  if (hay("vulkaninfo") && !dormida) assert.ok(valor(grupos.graficos, etiquetas.vulkan), `cambió la salida de vulkaninfo. ${rompe}`)
  assert.match(valor(grupos.entorno, etiquetas.ags), /\d+\.\d+/, `ags --version. ${rompe}`)
  if (process.env.HYPRLAND_INSTANCE_SIGNATURE) {
    assert.match(valor(grupos.entorno, etiquetas.compositor), /\d+\.\d+/, `hyprctl version -j. ${rompe}`)
    assert.ok(filas(grupos.monitores).length, `hyprctl monitors -j. ${rompe}`)
  }
})
