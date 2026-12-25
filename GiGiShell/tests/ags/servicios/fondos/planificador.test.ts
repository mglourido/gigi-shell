// El temporizador de las franjas con un motor, un reloj y un disco de mentira.
import { test, beforeEach } from "node:test"
import assert from "node:assert/strict"
import { simular, GLib, relojes, turno } from "../energia/_falsos.ts"

/** Respuestas de `next-change` pendientes de que el test las resuelva. */
let consultas: { dar: (s: string) => void; fallar: () => void }[] = []
let reevaluaciones = 0
let reanudar = () => {}
const vigilados = new Map<string, () => void>()
const esperas = new Map<number, number>()

simular({
  "gi://GLib": {
    default: {
      ...GLib,
      PRIORITY_DEFAULT_IDLE: 200,
      get_user_config_dir: () => "/falso",
      timeout_add_seconds: (p: number, s: number, fn: () => unknown) => {
        const id = GLib.timeout_add_seconds(p, s, fn)
        esperas.set(id, s)
        return id
      },
    },
  },
  "gi://Gio": {
    default: {
      FileMonitorFlags: { NONE: 0 },
      File: { new_for_path: (r: string) => ({ monitor_file: () => ({ connect: (_: string, fn: () => void) => vigilados.set(r, fn) }) }) },
    },
  },
  "ags/process": {
    execAsync: () => new Promise((dar, fallar) => consultas.push({ dar, fallar: () => fallar("salió con 1") })),
  },
  "../sistema/reanudacion.ts": { alReanudar: (fn: () => void) => { reanudar = fn } },
  "../../modulos/orion/data/wallpaperConfig": { reevaluar: async () => { reevaluaciones++ } },
})
const { initPlanificadorFondos } = await import("../../../../ags/servicios/fondos/planificador.ts")

/** Segundos de los temporizadores de franja armados (los rebotes van aparte). */
const armados = () => [...relojes.keys()].filter((id) => esperas.has(id)).map((id) => esperas.get(id))
const vencer = (id: number) => { const fn = relojes.get(id)!; relojes.delete(id); fn() }
/** Simula un cambio en un fichero vigilado y deja pasar su rebote. */
const tocar = (fichero: string) => {
  vigilados.get(`/falso/gigishell/${fichero}`)!()
  vencer([...relojes.keys()].at(-1)!)
}

initPlanificadorFondos()

beforeEach(async () => {
  consultas = []
})

test("al arrancar reevalúa y arma el límite con su colchón", async () => {
  await turno()
  assert.equal(reevaluaciones, 1)
  tocar("wallpapers.json")
  consultas.at(-1)!.dar("600\n")
  await turno()
  assert.deepEqual(armados(), [602])
})

test("dos cambios seguidos dejan un solo temporizador, el del último cálculo", async () => {
  tocar("wallpapers.json")
  tocar("wallpaper.json")
  consultas[0].dar("100")
  consultas[1].dar("200")
  await turno()
  assert.deepEqual(armados(), [202])
})

test("sin límite, con salida rara o con el motor roto no se arma nada", async () => {
  for (const salida of ["", "0", "-5", "nunca", null]) {
    tocar("wallpaper.json")
    if (salida === null) consultas.at(-1)!.fallar()
    else consultas.at(-1)!.dar(salida)
    await turno()
    assert.deepEqual(armados(), [], String(salida))
  }
})

test("al vencer y al reanudar se reevalúa y se vuelve a armar", async () => {
  for (const disparar of [() => vencer([...relojes.keys()].at(-1)!), () => reanudar()]) {
    tocar("wallpaper.json")
    consultas.at(-1)!.dar("60")
    await turno()
    const antes = reevaluaciones
    disparar()
    await turno()
    assert.equal(reevaluaciones, antes + 1)
    consultas.at(-1)!.dar("90")
    await turno()
    assert.deepEqual(armados(), [92])
  }
})
