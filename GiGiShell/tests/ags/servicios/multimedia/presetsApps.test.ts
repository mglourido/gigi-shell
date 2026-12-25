// Presets de volumen por app: se imponen al aparecer el stream y después siguen al volumen real.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, execAsync, ficheros, GLib, simular, vencer } from "../energia/_falsos.ts"

function crearStream(id: number, app: string, volumen = 1) {
  const manejadores = new Map<number, () => void>()
  let siguiente = 1
  const s = {
    id,
    volume: volumen,
    get_pw_property: (clave: string) => (clave === "application.name" ? app : null),
    connect(_senal: string, cb: () => void) { manejadores.set(siguiente, cb); return siguiente++ },
    disconnect(n: number) { manejadores.delete(n) },
    /** Cambio de volumen que llega de PipeWire (propio o ajeno). */
    notificar(v = s.volume) { s.volume = v; for (const cb of [...manejadores.values()]) cb() },
    manejadores,
  }
  return s
}

const senales = new Map<string, (audio: unknown, stream: any) => void>()
const vivos: ReturnType<typeof crearStream>[] = []
const audio = {
  get_streams: () => vivos,
  get_recorders: () => [],
  connect: (senal: string, cb: (audio: unknown, stream: any) => void) => senales.set(senal, cb),
}
ficheros.set("/falso/config/gigishell/audioPresets.json",
  JSON.stringify({ "app:spk:reproductor": 0.4, "app:spk:juego": 0.6 }))
// La gracia (1,5 s) se vence aparte: `vencer()` dispara de golpe todos los temporizadores.
const gracias: Array<() => unknown> = []
const conGracia = {
  ...GLib,
  timeout_add: (p: number, ms: number, fn: () => unknown) =>
    ms >= 1000 ? (gracias.push(fn), 0) : GLib.timeout_add(p, ms, fn),
}
const finDeGracia = () => { for (const fn of gracias.splice(0)) fn() }
simular({
  "gi://GLib": { default: conGracia },
  "gi://AstalWp": { default: { get_default: () => ({ audio }) } },
  ags: { createState },
  "ags/process": { execAsync },
})
const p = await import("../../../../ags/servicios/multimedia/presetsApps.ts")
p.initPresetsApps()

const alta = (s: ReturnType<typeof crearStream>) => senales.get("stream-added")!(audio, s)

test("clave y nombre del preset toleran props incompletas", () => {
  assert.equal(p.clavePreset("speaker", "Brave"), "app:spk:brave")
  assert.equal(p.clavePreset("mic", "Brave"), "app:mic:brave")
  assert.equal(p.nombreDeProps({ "node.name": "mpv", "media.name": "video" }), "mpv")
  assert.equal(p.nombreDeProps(null), "App")
})

test("`recordarPreset` no crea claves nuevas ni guarda basura", () => {
  p.recordarPreset("app:spk:desconocida", 0.9)
  p.recordarPreset("app:spk:juego", NaN)
  assert.deepEqual(p.audioPresets.get(), { "app:spk:reproductor": 0.4, "app:spk:juego": 0.6 })
})

test("un stream sin preset no se toca ni se guarda", () => {
  const s = crearStream(1, "Otra", 0.7)
  alta(s)
  vencer(); vencer()
  s.notificar(0.2)
  assert.equal(p.audioPresets.get()["app:spk:otra"], undefined)
  assert.equal(s.volume, 0.2)
})

test("al aparecer se impone el preset y durante la gracia la app no lo pisa", () => {
  const s = crearStream(2, "Juego", 1)
  alta(s)
  s.notificar()          // inicialización
  vencer()               // escribe
  assert.equal(s.volume, 0.6)
  vencer()               // comprueba que ha cuajado
  s.notificar(1)         // la app se pone a 100 % nada más arrancar
  assert.equal(s.volume, 0.6)
})

test("lo que el usuario mueve durante la gracia manda: no se vuelve al valor anterior", () => {
  const s = crearStream(3, "Reproductor", 1)
  alta(s)
  s.notificar()
  vencer(); vencer()
  assert.equal(s.volume, 0.4)
  // Lo que hace el deslizador de Quick Settings: guarda el preset y escribe.
  p.setAudioPresets({ ...p.audioPresets.get(), "app:spk:reproductor": 0.2 })
  s.notificar(0.2)
  assert.equal(s.volume, 0.2)
})

test("pasada la gracia el preset sigue al volumen real, y la baja suelta el manejador", () => {
  const s = crearStream(4, "Reproductor", 0.2)
  alta(s)
  vencer(); vencer()
  finDeGracia()
  s.notificar(0.55)
  assert.equal(p.audioPresets.get()["app:spk:reproductor"], 0.55)
  senales.get("stream-removed")!(audio, s)
  assert.equal(s.manejadores.size, 0)
})
