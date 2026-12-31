// Edad de Hyprland leída de /proc: el formato de stat es del kernel.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { ficheros, GLib, simular } from "../../servicios/energia/_falsos.ts"

let procesos: string[] | null = []
simular({ "gi://GLib": { default: { ...GLib, Dir: { open: () => {
  if (!procesos) throw new Error("sin /proc")
  let i = 0
  return { read_name: () => procesos![i++] ?? null, close: () => {} }
} } } } })
const { extraerDatosProceso } = await import("../../../../ags/servicios/aplicaciones/procesos.ts")
const m = await import("../../../../ags/modulos/medicion-arranque/edadHyprland.ts")
/** Línea de stat: pid (nombre) estado ppid … con el inicio en el campo 22. */
const stat = (nombre: string, padre: number, inicio: number) => `1 (${nombre}) S ${padre} ${"0 ".repeat(17)}${inicio} 0`
beforeEach(() => { ficheros.clear(); procesos = []; ficheros.set("/proc/uptime", "100.50 3.0") })

test("el nombre puede llevar paréntesis y espacios", () => {
  assert.deepEqual(extraerDatosProceso(stat("mi (raro) x", 4, 77)), { nombre: "mi (raro) x", padre: 4, inicioTics: 77 })
  assert.equal(extraerDatosProceso("basura"), null)
  assert.equal(extraerDatosProceso("1 (x) S"), null)
})

test("sube por los padres hasta Hyprland", () => {
  ficheros.set("/proc/self/stat", stat("gjs", 20, 900))
  ficheros.set("/proc/20/stat", stat("sh", 10, 800))
  ficheros.set("/proc/10/stat", stat("Hyprland", 1, 4000))
  assert.equal(m.edadHyprlandMs(), 60500)
})

test("si no es un ancestro, busca el Hyprland más reciente", () => {
  ficheros.set("/proc/self/stat", stat("gjs", 1, 900))
  procesos = ["cpuinfo", "5", "6", "7"]
  ficheros.set("/proc/5/stat", stat("Hyprland", 1, 1000))
  ficheros.set("/proc/6/stat", stat("Hyprland", 1, 9000))
  ficheros.set("/proc/7/stat", stat("otro", 1, 9900))
  assert.equal(m.edadHyprlandMs(), 10500)
})

test("sin datos devuelve null", () => {
  assert.equal(m.edadHyprlandMs(), null)
  procesos = null
  assert.equal(m.edadHyprlandMs(), null)
  ficheros.delete("/proc/uptime")
  assert.equal(m.edadHyprlandMs(), null)
})
