// Los iconos de volumen y micrófono de la barra: clic, clic derecho y rueda sobre el dispositivo por
// defecto VIGENTE, visibilidad del micro y que al desmontar no quede ninguna señal ni temporizador.
import assert from "node:assert/strict"
import test, { mock } from "node:test"
import { createState, pulsar, textos } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { anotado, desmontar, deTipo, emisor, espia } from "../../../_dobles.ts"

mock.timers.enable({ apis: ["setTimeout"] })

let siguienteId = 0
const altavoz = (extra = {}) => emisor({ id: ++siguienteId, isDefault: false, volume: 0.5, mute: false, icon: "audio-card", ...extra })
const micro = (extra = {}) => emisor({ mute: false, device: {}, route: null, ...extra })
const audio = emisor({
  defaultSpeaker: altavoz() as any, defaultMicrophone: micro() as any,
  microphones: [] as any[], recorders: [] as any[],
  get_speakers: () => salidas,
})
let salidas = [audio.defaultSpeaker]
audio.microphones = [audio.defaultMicrophone]
const [visible, ponerVisible] = createState(true)
const [refrescar] = createState(true)
const [ignoradas] = createState([] as string[])
const [origenes] = createState({})
const [pendiente] = createState(false)
let enUso = false

let volumen: any, microfono: any
if (!sinAgs) {
  const dobles = {
    "ags/gtk4": { Gdk: { BUTTON_SECONDARY: 3 } },
    "gi://AstalWp": { default: { get_default: () => ({ audio }), Available: { NO: 1 } } },
    "ags/modulos/barra/componentes/tituloBarra": { tituloBarra: (w: any, f: unknown) => { w.titulo = f } },
    "ags/modulos/barra/componentes/pulso": { pulsar() {} },
    "ags/servicios/multimedia/capturasMicrofono": { hayUsoDeMicrofono: () => enUso },
    "ags/servicios/multimedia/origenCapturas": {
      clasificacionPendiente: pendiente, origenCapturas: origenes, sincronizarOrigenes: espia("origenes"),
    },
    "ags/modulos/ajustes/preferences": { microfonoAppsIgnoradas: ignoradas },
  }
  volumen = await cargarTsx("ags/modulos/barra/indicadores/audio/Volumen.tsx", { dobles })
  microfono = await cargarTsx("ags/modulos/barra/indicadores/audio/Microfono.tsx", { dobles })
}

const montarVolumen = () => volumen.default({ visibilidad: { visible, refrescar } })

test("volumen: el clic derecho silencia, la rueda sube y baja entre 0 y 100 %", { skip: sinAgs }, () => {
  const s = audio.defaultSpeaker
  const w = montarVolumen()
  // El clic izquierdo es de la pastilla que lo envuelve (Ajustes rápidos): aquí no puede haber otro.
  assert.equal(w.props.onClicked, undefined)
  const derecho = deTipo(w, "Gtk.GestureClick")[0]
  derecho.props.onPressed()
  assert.equal(s.mute, true)
  derecho.props.onPressed()
  assert.equal(s.mute, false)
  const rueda = deTipo(w, "Gtk.EventControllerScroll")[0]
  rueda.props.onScroll(null, 0, -1)
  assert.equal(Math.round(s.volume * 100), 55, "rueda hacia arriba sube")
  rueda.props.onScroll(null, 0, 100)
  assert.equal(s.volume, 0)
  rueda.props.onScroll(null, 0, -100)
  assert.equal(s.volume, 1)
  // Por encima del 100 % (puesto desde otra app): subir no lo recorta y bajar va de 5 en 5.
  s.volume = 1.3
  rueda.props.onScroll(null, 0, -1)
  assert.equal(s.volume, 1.3)
  rueda.props.onScroll(null, 0, 1)
  assert.equal(Math.round(s.volume * 100), 125)
  desmontar()
})

test("volumen: sigue al nuevo altavoz por defecto y los clics van a él", { skip: sinAgs }, () => {
  const viejo = audio.defaultSpeaker
  viejo.mute = false
  const w = montarVolumen()
  const nuevo = altavoz({ volume: 0.3 })
  salidas = [nuevo]
  nuevo.isDefault = true
  audio.avisar("notify::speakers")
  assert.equal(audio.defaultSpeaker, viejo, "Astal aún conserva la referencia anterior")
  assert.equal(viejo.escuchas(), 0, "sin señales colgadas del anterior")
  assert.equal(w.titulo(), "30")
  deTipo(w, "Gtk.GestureClick")[0].props.onPressed()
  assert.deepEqual([nuevo.mute, viejo.mute], [true, false])
  nuevo.avisar("notify::mute")
  assert.deepEqual(w.props.cssClasses(), ["volume", "bt-muted"])
  salidas = []
  audio.avisar("notify::speakers")
  assert.equal(w.titulo(), "Sin dispositivo de salida")
  deTipo(w, "Gtk.GestureClick")[0].props.onPressed()
  deTipo(w, "Gtk.EventControllerScroll")[0].props.onScroll(null, 0, -1)
  assert.deepEqual(w.props.cssClasses(), ["volume", "no-output"])
  desmontar()
  assert.deepEqual([audio.escuchas(), nuevo.escuchas()], [0, 0])
  audio.defaultSpeaker = altavoz()
  salidas = [audio.defaultSpeaker]
})

test("volumen: desmontar cancela las resincronizaciones diferidas", { skip: sinAgs }, () => {
  const w = montarVolumen()
  desmontar()
  audio.defaultSpeaker.volume = 0.9
  mock.timers.tick(5000)
  assert.equal(w.titulo(), "50")
})

test("micrófono: solo se ve con micro real y una app capturando; el clic derecho silencia", { skip: sinAgs }, () => {
  enUso = false
  const w = microfono.default()
  assert.equal(w.props.visible(), false)
  enUso = true
  audio.avisar("recorder-added")
  assert.equal(w.props.visible(), true)
  audio.microphones = [micro({ device: null })]
  audio.avisar("microphone-removed")
  assert.equal(w.props.visible(), false, "una fuente virtual no es un micro")
  audio.microphones = [micro({ route: { available: 1 } })]
  audio.avisar("notify::microphones")
  assert.equal(w.props.visible(), false, "ruta no disponible")
  audio.microphones = [audio.defaultMicrophone]
  audio.avisar("notify::microphones")

  const m = audio.defaultMicrophone
  let reclamado = false
  deTipo(w, "Gtk.GestureClick")[0].props.onPressed({ set_state: () => { reclamado = true } })
  assert.equal(m.mute, true)
  assert.ok(reclamado, "el clic no llega al botón de la pastilla, que abriría Quick Settings")
  assert.deepEqual(textos(w, false), ["󰍭"])
  const otro = micro()
  audio.defaultMicrophone = otro
  audio.avisar("notify::default-microphone")
  assert.equal(m.escuchas(), 0)
  assert.deepEqual(textos(w, false), ["󰍬"])
  desmontar()
  assert.deepEqual([audio.escuchas(), otro.escuchas()], [0, 0])
  anotado()
})

test("volumen: lo que cambia mientras la barra baja no se pierde", { skip: sinAgs }, () => {
  const antes = audio.defaultSpeaker
  const s = altavoz()
  audio.defaultSpeaker = s
  salidas = [s]
  // Al revelarse, la barra enciende `refrescar` y 200 ms después `visible`.
  ponerVisible(false)
  const w = montarVolumen()
  s.volume = 0.8
  s.avisar("notify::volume")
  ponerVisible(true)
  assert.equal(w.titulo(), "80")
  desmontar()
  audio.defaultSpeaker = antes
  salidas = [antes]
})
