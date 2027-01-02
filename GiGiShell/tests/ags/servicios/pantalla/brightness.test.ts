// Los dos backends de brillo, con brightnessctl, ddcutil, sysfs y udev falsos. Aquí los fallos son
// mudos: un slider que vuelve solo, que no aparece, o que escribe en el LED de scroll-lock.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, ficheros, Gio, GLib, simular, sistema, turno } from "../energia/_falsos.ts"

const [brightnessOsdEnabled, ponerOsdActivo] = createState(false)
let udev: (action: string, device: any) => void = () => {}
const sysfs = { brillo: 0, max: 400 }
const dispositivo = {
  get_sysfs_attr_as_int: () => sysfs.max,
  get_sysfs_attr_as_int_uncached: () => sysfs.brillo,
}

simular({
  "ags": { createState },
  "ags/process": { execAsync },
  "gi://GLib": { default: GLib },
  "gi://Gio": { default: Gio },
  "gi://GUdev": { default: { Client: class {
    query_by_sysfs_path() { return dispositivo }
    connect(_s: string, fn: any) { udev = (a, d) => fn(this, a, d) }
  } } },
  "../../estado/preferencias.ts": { brightnessOsdEnabled },
})

let instancia = 0
const cargar = () => import(`../../../../ags/servicios/pantalla/brightness.ts?${instancia++}`)

async function portatil(brilloInicial: number, max = 400) {
  ficheros.clear()
  sysfs.max = max
  sysfs.brillo = Math.round(brilloInicial * max)
  ficheros.set("/sys/class/backlight/intel_backlight/brightness", `${sysfs.brillo}\n`)
  ficheros.set("/sys/class/backlight/intel_backlight/max_brightness", `${max}\n`)
  ejecutados.length = 0
  sistema.responder = () => ""
  return cargar()
}

/** Lo que hacen brightnessctl y el kernel con la última orden: escribir (con el mínimo de `-n`) y avisar. */
function eco() {
  const argv = ejecutados.filter((a) => a[0] === "brightnessctl").at(-1)!
  const minimo = Number(argv.find((a) => a.startsWith("-n"))?.slice(2) ?? 1)
  sysfs.brillo = Math.max(minimo, Math.round(sysfs.max * parseInt(argv.at(-1)!, 10) / 100))
  udev("change", dispositivo)
}

const casi = (real: number, esperado: number) => assert.ok(Math.abs(real - esperado) < 0.01, `${real} ≠ ${esperado}`)

test("portátil: escribe siempre sobre la clase backlight", async () => {
  const b = await portatil(0.5)
  casi(b.brightness.get(), 0.675)
  b.applyBrightness(1)
  assert.deepEqual(ejecutados.at(-1), ["brightnessctl", "-c", "backlight", "-n2", "s", "100%"])
})

test("portátil: el eco de udev no devuelve el slider al suelo en la zona atenuada", async () => {
  for (const max of [100, 400, 96000]) {
    const b = await portatil(0.5, max)
    b.applyBrightness(0.1); eco()
    casi(b.brightness.get(), 0.1)
    b.stepBrightness(-0.05); eco()
    casi(b.brightness.get(), 0.05)
    assert.ok(b.softwareDim.get() < 1)
  }
})

test("portátil: un cambio hecho fuera del shell sí se adopta", async () => {
  const b = await portatil(0.5)
  b.applyBrightness(0.1); eco()
  sysfs.brillo = 200
  udev("change", dispositivo)
  casi(b.brightness.get(), 0.675)
})

const DETECT = (bloques: string) => `${bloques}\n`
const BUENO = "Display 1\n   I2C bus:          /dev/i2c-7\n   DRM connector:    card1-DP-3\n   Monitor:          AAA:Panel:0\n"
const MUDO = "Invalid display\n   I2C bus:          /dev/i2c-3\n   DRM connector:    card1-DP-1\n   Monitor:          BBB:Otro:0\n"

async function sobremesa(detect: string, getvcp = "VCP 10 C 50 100\n") {
  ficheros.clear()
  ejecutados.length = 0
  sistema.responder = (argv) => {
    if (argv.includes("detect")) return detect
    if (argv.includes("getvcp")) {
      if (argv[argv.indexOf("--bus") + 1] !== "7") throw new Error("DDC communication failed")
      return getvcp
    }
    return ""
  }
  const b = await cargar()
  for (let i = 0; i < 4; i++) await turno()
  return b
}

test("sobremesa: lee bus y valor de ddcutil y todo va bajo timeout", async () => {
  const b = await sobremesa(DETECT(BUENO))
  assert.equal(b.brightnessSupported.get(), true)
  casi(b.brightness.get(), 0.675)
  assert.ok(ejecutados.every((a) => a[0] === "timeout"))
})

test("sobremesa: un monitor sin DDC delante no oculta al que sí lo tiene", async () => {
  const b = await sobremesa(DETECT(`${MUDO}\n${BUENO}`))
  assert.equal(b.brightnessSupported.get(), true)
  casi(b.brightness.get(), 0.675)
})

test("sobremesa: sin DDC/CI utilizable no hay backend", async () => {
  for (const [detect, getvcp] of [
    ["", ""], [MUDO, ""], ["ddcutil: command not found", ""],
    [BUENO, "VCP 10 ERR\n"], [BUENO, "VCP 10 C 50 0\n"], [BUENO, ""],
  ]) {
    const b = await sobremesa(DETECT(detect), getvcp)
    assert.equal(b.brightnessSupported.get(), false, detect + getvcp)
    b.stepBrightness(0.1)
    assert.ok(ejecutados.every((a) => !a.includes("setvcp")))
  }
})

test("sobremesa: un arrastre se agrupa y al soltar se escribe el último valor", async () => {
  const b = await sobremesa(DETECT(BUENO), "VCP 10 C 50 200\n")
  ejecutados.length = 0
  for (const v of [0.5, 0.6, 0.7, 1]) b.applyBrightness(v)
  assert.equal(ejecutados.length, 1, "una sola escritura en vuelo")
  for (let i = 0; i < 4; i++) await turno()
  assert.deepEqual(ejecutados.map((a) => a.at(-1)), ["46", "200"])
})

test("arranque: el OSD sale con los dos backends si el brillo no está al máximo", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  ponerOsdActivo(true)
  t.after(() => ponerOsdActivo(false))
  for (const [cargarEquipo, visible] of [
    [() => portatil(0.5), true], [() => portatil(1), false],
    [() => sobremesa(DETECT(BUENO)), true], [() => sobremesa(DETECT(BUENO), "VCP 10 C 100 100\n"), false],
    [() => sobremesa(DETECT("")), false],
  ] as const) {
    const b = await cargarEquipo()
    await b.brilloDetectado
    b.showBrightnessOSD(true)
    assert.equal(b.brightnessOsdVisible.get(), visible)
    t.mock.timers.tick(2000)
    assert.equal(b.brightnessOsdVisible.get(), false)
  }
})
