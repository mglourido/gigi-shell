// Presets por aparato: se aplican al aparecer (acotados al 200 %) y luego siguen al volumen real.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, ficheros, GLib, simular, vencer } from "../energia/_falsos.ts"

function crearEndpoint(id: number, name: string | null, volumen = 1) {
  const manejadores = new Map<number, () => void>()
  let n = 1
  const ep = {
    id, name, description: null, volume: volumen, manejadores,
    connect(_s: string, cb: () => void) { manejadores.set(n, cb); return n++ },
    disconnect(m: number) { manejadores.delete(m) },
    notificar(v = ep.volume) { ep.volume = v; for (const cb of [...manejadores.values()]) cb() },
  }
  return ep
}

const senales = new Map<string, (audio: unknown, ep: any) => void>()
const audio = {
  get_speakers: () => [],
  get_microphones: () => [],
  connect: (senal: string, cb: (audio: unknown, ep: any) => void) => senales.set(senal, cb),
}
ficheros.set("/falso/config/gigishell/audioPresets.json", JSON.stringify({
  "dev:spk:cascos": 0.35,
  "dev:spk:roto": 7,
}))
simular({
  "gi://GLib": { default: GLib },
  "gi://AstalWp": { default: { get_default: () => ({ audio }) } },
  ags: { createState },
  "ags/process": { execAsync },
})
const { audioPresets } = await import("../../../../ags/servicios/multimedia/presetsApps.ts")
const d = await import("../../../../ags/servicios/multimedia/presetsDispositivos.ts")
d.initPresetsDispositivos()

test("la clave del aparato sobrevive a que PipeWire le cambie el id", () => {
  assert.equal(d.claveDispositivo("speaker", crearEndpoint(1, "cascos")), "dev:spk:cascos")
  assert.equal(d.claveDispositivo("mic", { id: 2, name: "", description: "Micro USB" }), "dev:mic:Micro USB")
  assert.equal(d.claveDispositivo("mic", { id: 3 }), "dev:mic:id:3")
})

test("al enchufar se impone su preset y sin preset no se toca ni se guarda", () => {
  const con = crearEndpoint(10, "cascos")
  const sin = crearEndpoint(11, "altavoz", 0.8)
  senales.get("speaker-added")!(audio, con)
  senales.get("speaker-added")!(audio, sin)
  con.notificar()
  vencer(); vencer()
  assert.equal(con.volume, 0.35)
  sin.notificar(0.6)
  assert.equal(sin.volume, 0.6)
  assert.equal(audioPresets.get()["dev:spk:altavoz"], undefined)
})

test("un preset disparatado en el fichero no pasa del 200 %", () => {
  const ep = crearEndpoint(20, "roto")
  senales.get("speaker-added")!(audio, ep)
  vencer(); vencer()
  assert.deepEqual(ejecutados.at(-1), ["wpctl", "set-volume", "20", "2.00"])
})

test("pasado el eco, el preset sigue al volumen; al desenchufar se suelta el manejador", (t) => {
  const ep = crearEndpoint(30, "cascos", 0.35)
  senales.get("speaker-added")!(audio, ep)
  vencer()
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 10_000 })
  ep.notificar(0.5)
  assert.equal(audioPresets.get()["dev:spk:cascos"], 0.5)
  senales.get("speaker-removed")!(audio, ep)
  assert.equal(ep.manejadores.size, 0)
})
