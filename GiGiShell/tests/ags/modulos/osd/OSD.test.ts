// Los OSD de volumen y micrófono: cuándo salen, cuándo se van y que sigan al dispositivo por defecto
// de WirePlumber cuando cambia.
import assert from "node:assert/strict"
import test, { mock } from "node:test"
import { createState, porClase, textos } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { sinRestos } from "../_dobles.ts"

mock.timers.enable({ apis: ["setTimeout"] })

function emisor(datos: object) {
  const oyentes = new Map<number, [string, () => void]>()
  let id = 0
  const e: any = {
    ...datos,
    connect(senal: string, fn: () => void) { oyentes.set(++id, [senal, fn]); return id },
    disconnect(n: number) { oyentes.delete(n) },
    avisar(senal: string) { for (const [s, fn] of [...oyentes.values()]) if (s === senal) fn() },
    escuchas: () => oyentes.size,
  }
  return e
}
const altavoz = emisor({ volume: 0.5, mute: false })
const micro = emisor({ volume: 0.25, mute: false })
const audio = emisor({
  defaultSpeaker: altavoz, defaultMicrophone: micro,
  get_speakers: () => audio.defaultSpeaker ? [audio.defaultSpeaker] : [],
  get_microphones: () => audio.defaultMicrophone ? [audio.defaultMicrophone] : [],
})

const [osdVisible, setOsdVisible] = createState(false)
const [micOsdVisible, setMicOsdVisible] = createState(false)
const [volumeOsdEnabled, ponerVolumenActivo] = createState(true)
const [micOsdEnabled, ponerMicroActivo] = createState(true)
const [apagado] = createState(false)
const [brillo] = createState(0.8)

let osd: any, mic: any
if (!sinAgs) {
  const dobles = {
    "gi://AstalWp": { default: { get_default: () => ({ audio }) } },
    "ags/estado/shell": {
      osdVisible, setOsdVisible, micOsdVisible, setMicOsdVisible, brightness: brillo, brightnessOsdVisible: apagado,
    },
    "ags/modulos/ajustes/preferences": { volumeOsdEnabled, micOsdEnabled, barAutoHideEnabled: apagado },
    "ags/servicios/multimedia/volumenMicrofono": {
      fraccionMostradaMic: (v: number) => v * 2, porcentajeMic: (v: number) => Math.round(v * 200),
    },
    "ags/servicios/multimedia/presetsDispositivos": { claveDispositivo: () => "x" },
    "ags/servicios/multimedia/puntosDulces": { puntosDulces: createState({})[0] },
    "ags/componentes/conMarcaEnPista": { default: (pista: unknown) => pista },
    "ags/utilidades/inputRegion": { clipWindowInputToContent: () => () => {} },
    "ags/estado/visibilidadBarra": { obtenerControlVisibilidadBarra: () => ({ visible: apagado }) },
  }
  mic = await cargarTsx("ags/modulos/osd/MicOSD.tsx", { dobles })
  osd = await cargarTsx("ags/modulos/osd/OSD.tsx", { dobles: { ...dobles, "ags/modulos/osd/MicOSD": mic } })
}

const tarjeta = () => {
  const w = mic.TarjetaMicrofonoOSD()
  return { w, ver: () => [textos(w, false), w.props.cssClasses().at(-1)] }
}

test("al arrancar, el del micrófono sale solo si está abierto", { skip: sinAgs }, () => {
  mic.showMicOSD(true)
  assert.equal(micOsdVisible(), true)
  mock.timers.tick(2000)
  assert.equal(micOsdVisible(), false)
  for (const cerrado of [{ mute: true, volume: 0.25 }, { mute: false, volume: 0 }]) {
    Object.assign(micro, cerrado)
    mic.showMicOSD(true)
    assert.equal(micOsdVisible(), false)
  }
  Object.assign(micro, { mute: false, volume: 0.25 })
  audio.defaultMicrophone = null
  mic.showMicOSD(true)
  assert.equal(micOsdVisible(), false)
  audio.defaultMicrophone = micro
})

test("el del micrófono se calla en los primeros segundos de la sesión y luego dura dos", { skip: sinAgs }, () => {
  mic.showMicOSD()
  assert.equal(micOsdVisible(), false)
  mock.timers.tick(3000)
  mic.showMicOSD()
  mock.timers.tick(1500)
  mic.showMicOSD()
  mock.timers.tick(1999)
  assert.equal(micOsdVisible(), true, "el segundo cambio reinicia la cuenta")
  mock.timers.tick(1)
  assert.equal(micOsdVisible(), false)
  mic.showMicOSD()
  ponerMicroActivo(false)
  assert.equal(micOsdVisible(), false)
})

test("el de volumen respeta el ajuste, y al arrancar no sale en silencio", { skip: sinAgs }, () => {
  osd.showOSD()
  assert.equal(osdVisible(), true)
  mock.timers.tick(2000)
  assert.equal(osdVisible(), false)
  altavoz.mute = true
  osd.showOSD(true)
  assert.equal(osdVisible(), false)
  osd.showOSD()
  assert.equal(osdVisible(), true)
  ponerVolumenActivo(false)
  assert.equal(osdVisible(), false)
  osd.showOSD()
  assert.equal(osdVisible(), false)
  altavoz.mute = false
  ponerVolumenActivo(true)
})

test("la tarjeta del micrófono sigue sus señales y cambia de dispositivo sin dejar escuchas", { skip: sinAgs }, () => {
  const t = tarjeta()
  assert.deepEqual(t.ver(), [["󰍬", "50"], "osd-active"])
  micro.mute = true; micro.avisar("notify::mute")
  assert.deepEqual(t.ver(), [["󰍭", "50"], "osd-muted"])
  const otro = emisor({ volume: 0.4, mute: false })
  audio.defaultMicrophone = otro
  audio.avisar("notify::microphones")
  assert.equal(micro.escuchas(), 0)
  assert.deepEqual(t.ver(), [["󰍬", "80"], "osd-active"])
  otro.volume = 0; otro.avisar("notify::volume")
  assert.deepEqual(t.ver(), [["󰍭", "0"], "osd-muted"])
  audio.defaultMicrophone = null
  audio.avisar("notify::microphones")
  assert.deepEqual(t.ver(), [["󰍭", "—"], "osd-muted"])
})

test("la ventana enseña el volumen y el brillo vigentes y sigue al altavoz por defecto", { skip: sinAgs }, () => {
  const ventana = osd.default({})
  assert.deepEqual(porClase(ventana, "osd-container").map((w) => textos(w, false).at(-1)), ["80", "50", "—"],
    "orden: brillo, volumen, micrófono (sin dispositivo, por el test anterior)")
  const de = (clase: (c: string[]) => boolean) => porClase(ventana, "osd-container")
    .find((w) => clase([w.props.cssClasses].flat().map((c: any) => typeof c === "function" ? c() : c).flat()))
  const volumen = de((c) => c.includes("osd-volume") || c.includes("osd-muted") && !c.includes("osd-microphone"))
  assert.ok(textos(volumen, false).includes("50"))
  assert.ok(textos(de((c) => c.includes("osd-brightness")), false).includes("80"))
  const otro = emisor({ volume: 0.3, mute: false })
  audio.defaultSpeaker = otro
  audio.avisar("notify::speakers")
  assert.equal(altavoz.escuchas(), 0)
  assert.ok(textos(volumen, false).includes("30"))
  otro.volume = 0.9; otro.avisar("notify::volume")
  assert.ok(textos(volumen, false).includes("90"))
})

test("un monitor que se va se lleva sus OSD: ni suscripciones ni señales en el audio", { skip: sinAgs }, () => {
  audio.defaultSpeaker = altavoz
  audio.defaultMicrophone = micro
  sinRestos(() => osd.default({}), [altavoz, micro, audio])
})
