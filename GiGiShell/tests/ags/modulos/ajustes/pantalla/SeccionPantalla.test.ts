// Ajustes > Pantallas: cada selector, interruptor, botón, casilla y deslizador, hasta el parche o la
// llamada que llega al servicio de pantalla.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, emitir, porClase, pulsar, textos, valor, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, boton, desmontar, deTipo, espia } from "../../_dobles.ts"
import { alternar, cargarComunes, encendido, interruptor, junto } from "../_comunes.ts"

const estado = <T>(inicial: T) => { const [leer, poner] = createState(inicial); return Object.assign(leer, { poner }) }
const principal = {
  name: "DP-1", description: "Marca A", focused: true, width: 2560, height: 1440, refreshRate: 59.95, scale: 1,
  transform: 0, mirrorOf: "none", x: 0, y: 0, availableModes: ["a"], currentFormat: "XRGB8888", disabled: false,
}
const segundo = { ...principal, name: "HDMI-1", description: "Marca B", focused: false, x: 2560, currentFormat: "XRGB2101010" }
const monitors = estado([principal, segundo] as any[])
const panel = estado(true)
const monitorCaps = estado({ "DP-1": { bitdepth10: true, hdr: true, vrr: true } } as any)
const reglas = estado([] as any[])
const conReglas = estado(false)
const pausada = estado(false)
const modoActivo = estado(null as string | null)
const modos = estado([{ id: "m1", nombre: "Cine", temp: 3000, brightness: null }] as any[])
const vrr = estado(0)
const fps = estado(120)
const fpsJuego = estado(30)
const brillo = estado(0.5)
const luzActiva = estado(false)
const temperatura = estado(3500)
const hora = estado({ h: 9, m: 5 })
const prefs: Record<string, any> = {}
let sondeos = 0, relojes = 0

let m: any, modosUi: any, luz: any
if (!sinAgs) {
  const ruta = "ags/modulos/ajustes/pantalla"
  const servicio = {
    monitors, monitorPrefs: prefs, monitorCaps, applyPatch: espia("parche"), acquirePoll: () => { sondeos++ },
    releasePoll: () => { sondeos-- }, globalVrrMode: vrr, applyGlobalVrr: espia("vrr"), revisionPrefs: estado(0),
    nightRules: reglas, setNightRulesAndSave: espia("reglas"), nightRulesEnabled: conReglas,
    setNightRulesEnabled: espia("programacion"), luzPausadaPorJuego: pausada, idModoActivo: modoActivo,
    modosPantalla: modos, anadirModo: espia("anadirModo"), borrarModo: espia("borrarModo"),
    editarModo: espia("editarModo"), saveDisplayConfig: espia("guardar"), setManualTemp: espia("temperatura"),
    setNightLightManual: espia("luz"),
  }
  const comunes = await cargarComunes({
    "ags/servicios/pantalla/service": servicio,
    "ags/estado/shell": { settingsPanelVisible: panel, brightness: brillo, nightLightActive: luzActiva, nightLightTemp: temperatura },
    "ags/servicios/pantalla/brightness": { brightnessSupported: true, applyBrightness: espia("brillo") },
    "ags/utilidades/deslizador": { conectarCambioDeslizador: (d: any, fn: unknown) => { d.cambiar = fn } },
    "ags/modulos/ajustes/preferences": {
      fpsAnimaciones: fps, setFpsAnimaciones: espia("fps"), fpsAnimacionesJuego: fpsJuego,
      setFpsAnimacionesJuego: espia("fpsJuego"), OPCIONES_FPS_ANIMACIONES: [30, 60, 120],
    },
    "ags/servicios/pantalla/modes": {
      resolutionOptions: () => [{ w: 2560, h: 1440, native: true, key: "2560x1440" }, { w: 1920, h: 1080, key: "1920x1080" }],
      refreshOptions: () => [{ hz: 60, raw: "59.95" }, { hz: 144, raw: "143.97" }],
      bestRefreshFor: (_m: unknown, t: { w: number }) => t.w === 1920 ? "60.00" : null,
      matchScalePreset: (s: number) => s, SCALE_PRESETS: [1, 1.25], TRANSFORMS: [{ value: 0 }, { value: 1 }],
      CM_MODES: [{ value: "auto" }, { value: "hdr" }],
      computeRelativePosition: (ref: any, _s: unknown, lado: string) => `${lado}:${ref.x}`,
    },
    "ags/servicios/pantalla/schedule": { activeSetpoint: (_t: unknown, _r: unknown, c: string) => c === "temp" ? 3000 : null },
  })
  const base = (n: string, extra = {}) => cargarTsx(`${ruta}/${n}.tsx`, { dobles: { ...comunes, ...extra } })
  const CampoNumerico = await base("CampoNumerico")
  const Canales = await base("CanalesPantalla", { [`${ruta}/CampoNumerico`]: CampoNumerico })
  modosUi = await base("ModosPantalla", { [`${ruta}/CanalesPantalla`]: Canales })
  luz = await base("ControlesLuz")
  const Fps = await base("SelectorFps")
  m = await base("SeccionPantalla", {
    [`${ruta}/ModosPantalla`]: modosUi, [`${ruta}/ControlesLuz`]: luz, [`${ruta}/SelectorFps`]: Fps,
    [`${ruta}/CanalesPantalla`]: Canales,
    [`${ruta}/HorarioPantalla`]: {
      default: (p: any) => widget("regla", { label: p.regla.start }), claveReglaHorario: (r: any) => r.start,
      adquirirRelojHorario: () => { relojes++ }, liberarRelojHorario: () => { relojes-- }, horaHorario: hora,
    },
  })
}

const selector = (raiz: any, titulo: string) => junto(raiz, titulo, (n) => n.tipo === "DisplaySelect")
const elegir = (raiz: any, titulo: string, v: string) => { anotado(); selector(raiz, titulo).props.onSelect(v); return anotado() }

test("solo sondea los monitores con los ajustes a la vista, y lo suelta al desmontar", { skip: sinAgs }, () => {
  m.default()
  assert.deepEqual([sondeos, relojes], [1, 1])
  panel.poner(false)
  assert.deepEqual([sondeos, relojes], [0, 0])
  panel.poner(true)
  assert.deepEqual([sondeos, relojes], [1, 1])
  desmontar()
  assert.deepEqual([sondeos, relojes], [0, 0])
  panel.poner(false)
  panel.poner(true)
  assert.deepEqual([sondeos, relojes], [0, 0])
})

test("cada selector manda su parche al monitor elegido", { skip: sinAgs }, () => {
  const v = m.default()
  const parche = (titulo: string, valorElegido: string) => elegir(v, titulo, valorElegido)[0]
  assert.deepEqual(parche("Resolución", "1920x1080"), ["parche", principal, { mode: "1920x1080@60.00Hz" }])
  assert.deepEqual(parche("Resolución", "2560x1440"), ["parche", principal, { mode: "2560x1440@59.95Hz" }],
    "sin frecuencia calculable se conserva la actual")
  assert.deepEqual(parche("Frecuencia", "143.97"), ["parche", principal, { mode: "2560x1440@143.97Hz" }])
  assert.deepEqual(parche("Escala", "1.25"), ["parche", principal, { scale: 1.25 }])
  assert.deepEqual(parche("Rotación", "1"), ["parche", principal, { transform: 1 }])
  assert.deepEqual(parche("Posición (relativa a otro)", "left|HDMI-1"), ["parche", principal, { position: "left:2560" }])
  assert.deepEqual(elegir(v, "Posición (relativa a otro)", "left|YA-NO-ESTA"), [])
  assert.deepEqual(parche("Duplicar en", "HDMI-1"), ["parche", principal, { mirrorOf: "HDMI-1" }])
  assert.deepEqual(parche("Profundidad de color", "10"), ["parche", principal, { bitdepth: 10 }])
  assert.deepEqual(parche("Gestión de color", "hdr"), ["parche", principal, { cm: "hdr" }])
  assert.equal(valor(selector(v, "Profundidad de color").props.current), "8-bit")

  pulsar(boton(v, "HDMI-1"))
  assert.equal(valor(selector(v, "Profundidad de color").props.current), "10-bit")
  assert.deepEqual(parche("Escala", "1"), ["parche", segundo, { scale: 1 }])
  assert.deepEqual(valor(selector(v, "Duplicar en").props.options).map((o: any) => o.value), ["none", "DP-1"])
  monitors.poner([principal])
  assert.deepEqual(parche("Escala", "1"), ["parche", principal, { scale: 1 }], "desenchufado el elegido, salta a otro")
  monitors.poner([principal, segundo])
  desmontar()
})

test("globales: VRR y los dos topes de fps", { skip: sinAgs }, () => {
  const v = m.default()
  assert.deepEqual(elegir(v, "VRR / FreeSync", "2"), [["vrr", 2]])
  assert.deepEqual(elegir(v, "FPS máximos de las animaciones", "60"), [["fps", 60]])
  assert.deepEqual(elegir(v, "FPS máximos con un juego en foco", "30"), [["fpsJuego", 30]])
  assert.equal(valor(selector(v, "FPS máximos de las animaciones").props.current), "120 fps")
  vrr.poner(3)
  assert.equal(valor(selector(v, "VRR / FreeSync").props.current), "Solo videojuegos")
  desmontar()
})

test("programación horaria: interruptor, añadir regla y resumen de lo que está pasando", { skip: sinAgs }, () => {
  const v = m.default()
  anotado()
  alternar(v, "Usar la programación horaria")
  assert.deepEqual(anotado(), [["programacion", true]])
  const resumen = () => textos(v).find((t) => t.startsWith("Ahora ("))
  conReglas.poner(true)
  assert.match(resumen()!, /sin reglas vigentes/)
  reglas.poner([{ start: "08:00" }])
  assert.match(resumen()!, /09:05.*luz nocturna: 3000 K.*brillo: —/)
  modoActivo.poner("m1")
  assert.match(resumen()!, /el modo «Cine» está activo/)
  modoActivo.poner(null)
  anotado()
  pulsar(boton(v, "Añadir regla"))
  assert.deepEqual(anotado(), [["reglas", [{ start: "08:00" }, { start: "22:00", end: null, temp: 3500, brightness: null }]]])
  conReglas.poner(false)
  desmontar()
})

test("modos: añadir, renombrar, borrar y cambiar sus canales", { skip: sinAgs }, () => {
  const v = modosUi.default()
  anotado()
  pulsar(boton(v, "Añadir modo"))
  assert.deepEqual(anotado(), [["anadirModo", { nombre: "Nuevo modo", temp: 3500, brightness: null }]])
  const nombre = deTipo(v, "Gtk.Entry")[0]
  const confirmar = (texto: string) => { nombre.text = texto; nombre.get_text = () => nombre.text; nombre.set_text = (t: string) => { nombre.text = t }; nombre.props.onActivate() }
  confirmar("  Lectura ")
  confirmar("Cine")
  confirmar("   ")
  assert.deepEqual(anotado(), [["editarModo", "m1", { nombre: "Lectura" }]], "igual o vacío no guarda")
  assert.equal(nombre.text, "Cine", "un nombre vacío se repone")
  pulsar(porClase(v, "sp-rule-del")[0])
  assert.deepEqual(anotado(), [["borrarModo", "m1"]])

  const [luzNocturna, brilloModo] = deTipo(v, "DisplaySelect")
  for (const x of ["off", "keep", "on"]) luzNocturna.props.onSelect(x)
  brilloModo.props.onSelect("set")
  brilloModo.props.onSelect("keep")
  assert.deepEqual(anotado().map((a) => a[2]),
    [{ temp: 0 }, { temp: null }, { temp: 3000 }, { brightness: 60 }, { brightness: null }])

  const [kelvin, porcentaje] = deTipo(v, "entry")
  const escribir = (e: any, t: string) => { e.get_text = () => t; e.props.onActivate(); return anotado()[0][2] }
  assert.deepEqual(escribir(kelvin, "99999"), { temp: 6500 })
  assert.deepEqual(escribir(kelvin, "abc"), { temp: 1000 })
  assert.deepEqual(escribir(porcentaje, "0"), { brightness: 1 })
  assert.deepEqual(escribir(porcentaje, "45"), { brightness: 45 })
  desmontar()
})

test("brillo y luz nocturna manual: casillas, deslizadores e interruptor", { skip: sinAgs }, () => {
  const v = luz.default()
  anotado()
  const [casillaBrillo, casillaTemp] = deTipo(v, "InlineEditableValue")
  casillaBrillo.props.onCommit(70)
  assert.deepEqual(anotado(), [["brillo", 0.7], ["guardar"]])
  casillaTemp.props.onCommit(4200)
  assert.deepEqual(anotado(), [["temperatura", 4200]])
  const [deslizadorBrillo, deslizadorTemp] = deTipo(v, "Gtk.Scale")
  deslizadorBrillo.cambiar(1.4)
  assert.deepEqual(anotado(), [["brillo", 1], ["guardar"]], "acotado a 100 %")
  deslizadorTemp.cambiar(0.5)
  assert.deepEqual(anotado(), [["temperatura", 3750]])
  brillo.poner(0.9)
  assert.equal(deslizadorBrillo.props.adjustment.value, 0.9, "sigue al brillo cambiado por fuera")
  const sw = interruptor(v, "Luz nocturna manual")
  pulsar(sw)
  assert.deepEqual(anotado(), [["luz", true]])
  luzActiva.poner(true)
  assert.equal(encendido(sw), true)
  desmontar()
  brillo.poner(0.2)
  assert.equal(deslizadorBrillo.props.adjustment.value, 0.9, "desmontado ya no sigue")
})
