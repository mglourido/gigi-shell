// El proceso cava de la onda: su config, el formato de línea que se entiende, que viva solo con
// consumidores y que sin señal se ceda a la onda simulada (nunca congelada).
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, ficheros, GLib, relojes, simular, sistema, vencer } from "../energia/_falsos.ts"

let us = 1_000_000
let fuente: (serial: number | null) => void = () => {}
let cambiarGanancia: (g: number) => void = () => {}
let observadores = 0, cancelados = 0
const procesos: any[] = []
let leer: ((linea: string | null) => void) | null = null
let morir: () => void = () => {}
class SubprocessLauncher {
  env: Record<string, string> = {}
  setenv(k: string, v: string) { this.env[k] = v }
  spawnv(argv: string[]) {
    const p = {
      argv, env: this.env, senales: [] as number[], send_signal: (n: number) => p.senales.push(n),
      get_stdout_pipe: () => ({}), wait_finish: () => {},
      wait_async: (_c: unknown, cb: any) => { morir = () => cb(p, {}) },
    }
    procesos.push(p)
    return p
  }
}
class DataInputStream {
  read_line_async(_p: number, _c: unknown, cb: any) {
    leer = (linea) => cb({ read_line_finish_utf8: () => [linea] }, {})
  }
}
sistema.programas.add("cava")
simular({
  "gi://GLib": { default: {
    ...GLib, build_filenamev: (p: string[]) => p.join("/"), get_user_runtime_dir: () => "/falso/run",
    get_monotonic_time: () => us,
  } },
  "gi://Gio": { default: {
    SubprocessFlags: { STDOUT_PIPE: 1 }, SubprocessLauncher, DataInputStream,
    Cancellable: class { cancel() {} },
  } },
  ags: { createState },
  "./fuenteEspectroSpotify": { observarFuenteEspectroSpotify: (a: any, b: any) => {
    observadores++; fuente = a; cambiarGanancia = b
    return () => { cancelados++ }
  } },
})
const m = await import("../../../../ags/servicios/multimedia/espectro.ts")
const { ESCALA_ESPECTRO } = await import("../../../../ags/servicios/multimedia/normalizarEspectro.ts")
const linea = (v: number, n = m.BANDAS) => `${Array(n).fill(v * ESCALA_ESPECTRO).join(";")};`
const vivo = () => procesos.at(-1).senales.length === 0

test("un solo cava para todos, con su config, y muere con el último", () => {
  const soltarA = m.adquirirEspectro()
  const soltarB = m.adquirirEspectro()
  assert.deepEqual([observadores, procesos.length], [1, 0], "sin stream no hay cava")
  fuente(42)
  assert.deepEqual(procesos[0].argv, ["cava", "-p", "/falso/run/ags/cava.conf"])
  assert.match(procesos[0].env.PIPEWIRE_PROPS, /node\.dont-fallback = true.*node\.dont-reconnect = true/)
  const conf = ficheros.get("/falso/run/ags/cava.conf")!
  for (const clave of [`bars = ${m.BANDAS}`, "source = 42.monitor", "channels = mono", "data_format = ascii",
    `ascii_max_range = ${ESCALA_ESPECTRO}`, "autosens = 0"]) assert.ok(conf.split("\n").includes(clave), clave)
  soltarA(); soltarA()
  assert.ok(vivo())
  soltarB()
  assert.deepEqual([procesos[0].senales, cancelados], [[15], 1])
})

test("publica niveles con señal y cede tras la gracia sin ella", () => {
  procesos.length = 0; relojes.clear()
  const soltar = m.adquirirEspectro()
  fuente(7); cambiarGanancia(0.5)
  us += 1_000_000
  leer!(linea(0.1))
  assert.equal(m.espectroConSenal.get(), true)
  const niveles = m.nivelesEspectro.get()
  assert.equal(niveles.length, 13)
  assert.ok(niveles.every((v) => v > 0 && v <= 1))
  leer!("1;2;3"); leer!("a;b")
  assert.equal(m.nivelesEspectro.get(), niveles, "líneas mal formadas se ignoran")
  leer!(linea(0))
  assert.equal(m.espectroConSenal.get(), true, "un silencio corto no conmuta")
  us += 1_600_000; vencer()
  assert.equal(m.espectroConSenal.get(), false)

  leer!(linea(0.1))
  const antes = m.nivelesEspectro.get()
  cambiarGanancia(1)
  us += 100_000; leer!(linea(0.9))
  assert.equal(m.nivelesEspectro.get(), antes, "mientras se mezclan las ganancias se conserva la altura")
  us += 200_000; leer!(linea(0.9))
  assert.notEqual(m.nivelesEspectro.get(), antes)

  leer!(null) // cava se ha ido
  assert.deepEqual([m.espectroConSenal.get(), m.nivelesEspectro.get().every((v) => v === 0)], [false, true])
  soltar()
})

test("si cava muere o el stream se va, queda sin señal y se puede volver a arrancar", () => {
  procesos.length = 0
  const soltar = m.adquirirEspectro()
  fuente(8); morir()
  assert.equal(m.espectroConSenal.get(), false)
  fuente(9)
  assert.equal(procesos.length, 2)
  fuente(null)
  assert.deepEqual(procesos[1].senales, [15])
  soltar()
})
