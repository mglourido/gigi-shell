// El planificador de luz nocturna y brillo (service.ts). Lo que deja el equipo mal: reimponer el
// horario sobre lo que el usuario cambió, no devolver lo de antes al acabar una franja (también tras
// apagar el PC), o dejar `hyprsunset` en un estado distinto del que enseña el shell.
import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import {
  consolaAislada, createComputed, createState, ejecutados, execAsync, ficheros, GLib, simular, sistema, turno, vencer,
} from "../energia/_falsos.ts"

// Estado externo al módulo: se puede vaciar de oyentes para que una instancia anterior no reaccione.
function estado<T>(inicial: T) {
  let valor = inicial
  const oyentes = new Set<() => void>()
  const leer: any = () => valor
  leer.get = () => valor
  leer.subscribe = (fn: () => void) => { oyentes.add(fn); return () => oyentes.delete(fn) }
  return {
    leer,
    poner: (v: T) => { if (Object.is(v, valor)) return; valor = v; for (const fn of [...oyentes]) fn() },
    reiniciar: (v: T) => { oyentes.clear(); valor = v },
  }
}

const brillo = estado(0.5), soportado = estado(true), atenuacion = estado(1)
type Servicio = typeof import("../../../../ags/servicios/pantalla/service.ts")
let pantalla: Servicio
const colorSolicitado: Array<[number | null, number]> = []
const juegos = estado(false), ventanas = estado(0), tic = estado(0)
const appsQuePausan = estado<string[]>([]), pausaJuegos = estado(true)
const escrituras: number[] = []

// Reloj falso: hora de pared + desfase UTC en minutos (para el cambio de hora).
let reloj = { dia: 20000, h: 12, m: 0, desfase: 60 }
const fecha = () => {
  const { dia, h, m, desfase } = reloj
  return {
    get_hour: () => h, get_minute: () => m,
    to_unix: () => (dia * 1440 + h * 60 + m - desfase) * 60,
    get_utc_offset: () => desfase * 60 * 1e6,
  }
}
let uuid = 0

simular({
  "ags": { createState, createComputed },
  "ags/process": { execAsync },
  "gi://GLib": { default: {
    ...GLib,
    PRIORITY_DEFAULT_IDLE: 200,
    DateTime: { new_now_local: fecha },
    idle_add: (p: number, fn: () => unknown) => GLib.timeout_add(p, 0, fn),
    uuid_string_random: () => `id-${uuid++}`,
  } },
  "gi://AstalHyprland": { default: { get_default: () => ({ get_clients: () => clientes }) } },
  "./brightness": {
    applyBrightness: (v: number) => { escrituras.push(v); brillo.poner(v) },
    brightness: brillo.leer,
    brightnessSupported: soportado.leer,
    softwareDim: atenuacion.leer,
  },
  "./hyprsunset": {
    crearControlHyprsunset: () => (temperatura: number | null, atenuacion: number) => {
      colorSolicitado.push([temperatura, atenuacion])
      return Promise.resolve()
    },
  },
  "../juegos/registro": { hayJuegosAbiertos: juegos.leer, revisionVentanas: ventanas.leer },
  "../sistema/reloj": { ticReloj: tic.leer },
  "../../modulos/ajustes/preferences": {
    pausaLuzNocturnaApps: appsQuePausan.leer, pausaLuzNocturnaJuegos: pausaJuegos.leer,
  },
})

let clientes: { class: string }[] = []
const DISPLAY = "/falso/config/gigishell/display.json"
const disco = () => JSON.parse(ficheros.get(DISPLAY)!)
let instancia = 0

type Opciones = {
  disco?: Record<string, unknown> | string
  hora?: [number, number]
  brilloHardware?: number
  soportado?: boolean
  appsAbiertas?: string[]
}

/** Arranque de AGS: instancia nueva del servicio sobre lo que haya en disco. */
async function arrancar(o: Opciones = {}) {
  vencer()
  if (typeof o.disco === "string") ficheros.set(DISPLAY, o.disco)
  else if (o.disco) ficheros.set(DISPLAY, JSON.stringify(o.disco))
  juegos.reiniciar(false); ventanas.reiniciar(0); tic.reiniciar(0)
  appsQuePausan.reiniciar(o.appsAbiertas ?? []); pausaJuegos.reiniciar(true)
  brillo.reiniciar(o.brilloHardware ?? 0.5); soportado.reiniciar(o.soportado ?? true); atenuacion.reiniciar(1)
  clientes = (o.appsAbiertas ?? []).map((clase) => ({ class: clase }))
  const [h, m] = o.hora ?? [12, 0]
  reloj = { dia: reloj.dia + 1, h, m, desfase: 60 }
  escrituras.length = 0
  ejecutados.length = 0
  colorSolicitado.length = 0
  sistema.responder = () => ""
  pantalla = await import(`../../../../ags/servicios/pantalla/service.ts?${instancia++}`)
  pantalla.initDisplayService()
  return pantalla
}

/** Pasa al minuto indicado (del día siguiente si ya quedó atrás) y da el tic. */
function ir(h: number, m = 0) {
  const siguiente = h * 60 + m <= reloj.h * 60 + reloj.m ? 1 : 0
  reloj = { ...reloj, dia: reloj.dia + siguiente, h, m }
  tic.poner(tic.leer.get() + 1)
}

const global = (nightRules: unknown[], extra: Record<string, unknown> = {}) =>
  ({ global: { nightRulesEnabled: true, nightRules, ...extra } })
const noche = { start: "22:00", end: "07:00", temp: 3000, brightness: 30 }

test("sin display.json o con él corrupto arranca con valores seguros y sin escribir al hardware", async () => {
  for (const contenido of [undefined, "{roto", "null"]) {
    ficheros.clear()
    const s = await arrancar({ disco: contenido })
    assert.equal(s.nightRulesEnabled.get(), false)
    assert.deepEqual(s.nightRules.get(), [])
    assert.equal(pantalla.nightLightActive.get(), false)
    assert.deepEqual(escrituras, [])
  }
})

test("al arrancar solicita color neutro si la luz está apagada y el brillo no atenúa", async () => {
  await arrancar({ disco: {} })
  assert.deepEqual(colorSolicitado, [[null, 1]])
})

test("una franja aplica al empezar y al acabar devuelve lo de antes", async () => {
  await arrancar({ disco: { ...global([noche]), brightness: 0.8 }, hora: [21, 0], brilloHardware: 0.8 })
  assert.equal(pantalla.nightLightActive.get(), false)
  ir(22, 0)
  assert.deepEqual([pantalla.nightLightActive.get(), pantalla.nightLightTemp.get(), brillo.leer.get()], [true, 3000, 0.3])
  assert.deepEqual(colorSolicitado.at(-1), [3000, 1])
  ir(7, 0)
  assert.deepEqual([pantalla.nightLightActive.get(), pantalla.nightLightTemp.get(), brillo.leer.get()], [false, 4500, 0.8])
})

test("lo que el usuario cambia dentro de la franja no se reimpone ni se deshace al acabar", async () => {
  const s = await arrancar({ disco: { ...global([noche]), brightness: 0.8 }, hora: [22, 30], brilloHardware: 0.8 })
  s.setNightLightManual(false)
  brillo.poner(0.6)
  ir(22, 31)
  assert.deepEqual([pantalla.nightLightActive.get(), brillo.leer.get()], [false, 0.6])
  ir(7, 0)
  assert.deepEqual([pantalla.nightLightActive.get(), brillo.leer.get()], [false, 0.6])
})

test("el fin de una franja cruza un apagado: se restaura desde el apunte, no desde el hardware", async () => {
  await arrancar({ disco: { ...global([noche]), brightness: 0.8 }, hora: [23, 0], brilloHardware: 0.8 })
  vencer()
  const guardado = disco()
  assert.equal(guardado.franjasPendientes["22:00-07:00"].brightness.antes, 0.8)
  // El PC se apaga dentro de la franja: el monitor conserva el 30 %.
  await arrancar({ disco: guardado, hora: [9, 0], brilloHardware: 0.3 })
  assert.equal(brillo.leer.get(), 0.8)
  assert.equal(pantalla.nightLightActive.get(), false)
  vencer()
  assert.deepEqual(disco().franjasPendientes, {})
})

test("reiniciar dentro de una franja conserva el «antes» original", async () => {
  await arrancar({ disco: { ...global([noche]), brightness: 0.8 }, hora: [23, 0], brilloHardware: 0.8 })
  vencer()
  await arrancar({ disco: disco(), hora: [23, 30], brilloHardware: 0.3 })
  ir(7, 0)
  assert.equal(brillo.leer.get(), 0.8)
})

test("sin backend de brillo se espera: ni se pierde el disparo ni el apunte", async () => {
  await arrancar({ disco: { ...global([noche]), brightness: 0.8 }, hora: [23, 0], soportado: false })
  assert.deepEqual(escrituras, [])
  soportado.poner(true)
  assert.equal(brillo.leer.get(), 0.3)
})

test("el brillo atenuado por software se restaura al arrancar", async () => {
  const s = await arrancar({ disco: { brightness: 0.2 }, brilloHardware: 0.35 })
  assert.deepEqual(escrituras, [0.2])
  atenuacion.poner(0.35)
  vencer()
  assert.deepEqual(colorSolicitado.at(-1), [null, 0.35])
  assert.equal(s.nightOn.get(), false)
})

test("apagar el horario o borrar la franja en curso la salda", async () => {
  const s = await arrancar({ disco: { ...global([noche]), brightness: 0.8 }, hora: [23, 0], brilloHardware: 0.8 })
  s.setNightRulesEnabled(false)
  assert.deepEqual([pantalla.nightLightActive.get(), brillo.leer.get()], [false, 0.8])
  s.setNightRulesEnabled(true)
  assert.deepEqual([pantalla.nightLightActive.get(), brillo.leer.get()], [true, 0.3])
  s.setNightRulesAndSave([])
  assert.deepEqual([pantalla.nightLightActive.get(), brillo.leer.get()], [false, 0.8])
})

test("una regla de la hora que salta el cambio de hora se aplica igual", async () => {
  await arrancar({ disco: global([{ start: "02:30", end: null, temp: 2500 }]), hora: [1, 59] })
  pantalla.setNightLightManual(false)
  // 01:59 (UTC+1) → 03:00 (UTC+2): ha pasado un solo minuto.
  reloj = { ...reloj, h: 3, m: 0, desfase: 120 }
  tic.poner(tic.leer.get() + 1)
  assert.deepEqual([pantalla.nightLightActive.get(), pantalla.nightLightTemp.get()], [true, 2500])
})

test("un modo suspende el horario y al quitarlo vuelve lo de antes más lo que marque la hora", async () => {
  const modos = [{ id: "cine", nombre: "Cine", temp: 2000, brightness: 20 }]
  const s = await arrancar({ disco: { ...global([noche], { modos }), brightness: 0.8 }, hora: [12, 0], brilloHardware: 0.8 })
  s.alternarModo("cine")
  assert.deepEqual([pantalla.nightLightActive.get(), pantalla.nightLightTemp.get(), brillo.leer.get()], [true, 2000, 0.2])
  ir(22, 0)
  assert.deepEqual([pantalla.nightLightTemp.get(), brillo.leer.get()], [2000, 0.2])
  escrituras.length = 0
  s.alternarModo("cine")
  assert.deepEqual([pantalla.nightLightActive.get(), pantalla.nightLightTemp.get()], [true, 3000])
  assert.deepEqual(escrituras, [0.3], "desactivar escribe el brillo una sola vez")
  ir(7, 0)
  assert.deepEqual([pantalla.nightLightActive.get(), brillo.leer.get()], [false, 0.8])
})

test("el modo activo sobrevive al reinicio y uno borrado del JSON se olvida", async () => {
  const modos = [{ id: "cine", nombre: "Cine", temp: 2000, brightness: null }]
  const s = await arrancar({ disco: { global: { modos } } })
  s.alternarModo("cine")
  vencer()
  const otro = await arrancar({ disco: disco() })
  otro.alternarModo("cine")
  assert.equal(pantalla.nightLightActive.get(), false)
  const sin = await arrancar({ disco: { modoActivo: { id: "no-existe" }, global: { modos } } })
  sin.alternarModo("cine")
  assert.equal(pantalla.nightLightTemp.get(), 2000)
})

test("un juego abierto retiene la luz y al cerrarlo vuelve sola", async () => {
  const s = await arrancar({ disco: { nightLightActive: true, nightLightTemp: 3500 } })
  assert.equal(s.nightOn.get(), true)
  juegos.poner(true)
  assert.deepEqual([s.nightOn.get(), s.luzPausadaPorJuego.get()], [false, true])
  assert.equal(pantalla.nightLightActive.get(), true, "la pausa es un veto, no apaga el ajuste")
  juegos.poner(false)
  assert.equal(s.nightOn.get(), true)
})

test("tocar la luz a mano durante la partida levanta la pausa hasta cerrar el juego", async () => {
  for (const tocar of [
    (s: any) => s.toggleNightNow(),
    (s: any) => { s.setManualTemp(2800); vencer() },
  ]) {
    const s = await arrancar({ disco: { nightLightActive: true, nightLightTemp: 3500 } })
    juegos.poner(true)
    tocar(s)
    assert.equal(s.nightOn.get(), true)
    juegos.poner(false); juegos.poner(true)
    assert.equal(s.nightOn.get(), false, "la siguiente partida vuelve a pausar")
  }
})

test("confirmar la misma temperatura no levanta la pausa", async () => {
  const s = await arrancar({ disco: { nightLightActive: true, nightLightTemp: 3500 } })
  juegos.poner(true)
  s.setManualTemp(3500); vencer()
  assert.equal(s.nightOn.get(), false)
})

test("una app de la lista manual también pausa, sin detector de juegos", async () => {
  const s = await arrancar({ disco: { nightLightActive: true } })
  clientes = [{ class: "emulador-ejemplo" }]
  appsQuePausan.poner(["emulador"])
  assert.equal(s.nightOn.get(), false)
  clientes = []
  ventanas.poner(1)
  assert.equal(s.nightOn.get(), true)
})

test("cerrar una app que ya pausaba la luz al arrancar la restaura al instante", async () => {
  const s = await arrancar({ disco: { nightLightActive: true }, appsAbiertas: ["emulador"] })
  assert.equal(s.nightOn.get(), false)
  clientes = []
  ventanas.poner(1)
  assert.equal(s.nightOn.get(), true)
})

test("al arrancar solo se reconfigura el monitor que difiere de su preferencia", async () => {
  const pref = { mode: "2560x1440@144.00Hz", scale: 1, position: "0x0" }
  const monitor = (name: string, refreshRate: number) => ({
    name, description: `Marca ${name}`, width: 2560, height: 1440, refreshRate, scale: 1, x: 0, y: 0,
    disabled: false, mirrorOf: "none", transform: 0,
  })
  await arrancar({ disco: { monitors: { "Marca DP-1": pref, "Marca DP-2": pref } } })
  sistema.responder = (argv) => argv[1] === "monitors" ? JSON.stringify([monitor("DP-1", 144), monitor("DP-2", 60)]) : ""
  vencer(); await turno()
  const evals = ejecutados.filter((a) => a[1] === "eval").map((a) => a[2])
  assert.equal(evals.length, 1)
  assert.match(evals[0], /output = "DP-2".*mode = "2560x1440@144\.00"/)
})

test("cambiar la escala no olvida la profundidad de color guardada", async () => {
  const s = await arrancar({ disco: { monitors: { "Marca X": { bitdepth: 10, cm: "wide" } } } })
  s.applyPatch({ name: "DP-1", description: "Marca X", width: 1920, height: 1080, refreshRate: 60, scale: 1, x: 0, y: 0 }, { scale: 1.25 })
  const orden = ejecutados.find((a) => a[1] === "eval")![2]
  assert.match(orden, /scale = "1\.25", .*bitdepth = 10, cm = "wide"/)
  assert.equal(disco().monitors["Marca X"].mode, "1920x1080@60.00Hz")
})

test("si modetest falla para una GPU no se pierden las capacidades de las demás", async (t) => {
  const consola = consolaAislada([])
  t.after(consola.borrar)
  consola.falso("modetest", [
    '[ "$2" = gpu-buena ] || exit 255',
    'printf \'90\\t89\\tconnected\\tDP-1\\t600x340\\t1\\t89\\n\\t95 vrr_capable:\\n\\t\\tvalue: 1\\n\'',
  ].join("\n"))
  const s = await arrancar({ disco: {} })
  const responder = (argv: string[]) => {
    const orden = argv[2] ?? ""
    if (orden.includes("device/driver")) return "gpu-buena\ngpu-muda\n"
    if (orden.includes("modetest")) {
      return execFileSync("/bin/bash", ["-c", orden], { env: { PATH: `${consola.casa}/bin` }, encoding: "utf8" })
    }
    return ""
  }
  sistema.responder = responder
  // detectCaps corre dentro de initDisplayService: se repite sobre una instancia nueva.
  soportado.reiniciar(true)
  const otra = await import(`../../../../ags/servicios/pantalla/service.ts?caps`)
  otra.initDisplayService()
  for (let i = 0; i < 6; i++) await turno()
  assert.deepEqual(otra.monitorCaps.get(), { "DP-1": { vrr: true, bitdepth10: false, hdr: false } })
})

test("añadir, editar y borrar un modo se guarda, y el activo sigue a sus valores", async () => {
  const s = await arrancar({ disco: { brightness: 0.8 }, brilloHardware: 0.8 })
  s.anadirModo({ nombre: "Leer", temp: 3000, brightness: 40 })
  const [{ id }] = s.modosPantalla.get()
  vencer()
  assert.deepEqual(disco().global.modos, [{ id, nombre: "Leer", temp: 3000, brightness: 40 }])

  s.alternarModo(id)
  assert.deepEqual([pantalla.nightLightTemp.get(), brillo.leer.get()], [3000, 0.4])
  escrituras.length = 0
  s.editarModo(id, { nombre: "Lectura" })
  assert.deepEqual(escrituras, [], "cambiar el nombre no reaplica nada")
  s.editarModo(id, { temp: 2200, brightness: 30 })
  assert.deepEqual([pantalla.nightLightTemp.get(), brillo.leer.get()], [2200, 0.3])
  s.editarModo("no-existe", { temp: 1000 })
  assert.equal(pantalla.nightLightTemp.get(), 2200)

  s.borrarModo(id)
  assert.deepEqual([pantalla.nightLightActive.get(), brillo.leer.get()], [false, 0.8], "borrar el activo devuelve lo de antes")
  vencer()
  assert.deepEqual(disco().global.modos, [])
})

test("VRR y tearing se aplican al compositor en vivo y quedan guardados", async () => {
  const s = await arrancar({ disco: {} })
  ejecutados.length = 0
  s.applyGlobalVrr(2)
  s.applyAllowTearing(true)
  assert.deepEqual(ejecutados.map((a) => a.slice(0, 2).join(" ")), ["hyprctl eval", "hyprctl eval"])
  assert.deepEqual(ejecutados.map((a) => a[2]), [
    "hl.config({ misc = { vrr = 2 } })", "hl.config({ general = { allow_tearing = true } })",
  ])
  vencer()
  assert.deepEqual([disco().global.vrrMode, disco().global.allowTearing], [2, true])
})

test("la preferencia de un monitor se escribe al momento y se vuelve a leer igual", async () => {
  ficheros.delete(DISPLAY)
  const s = await arrancar({ disco: {} })
  s.saveMonitorPref("", { scale: 2 })
  assert.deepEqual(s.monitorPrefs, {}, "sin descripción no hay a quién atribuirlo")
  s.saveMonitorPref("Marca Y", { mode: "1920x1080@60.00Hz", scale: 1.25 })
  // Sin vencer ningún temporizador: un `hyprctl reload` inmediato lee ya el valor nuevo.
  assert.deepEqual(disco().monitors["Marca Y"], { mode: "1920x1080@60.00Hz", scale: 1.25 })
  assert.equal(s.revisionPrefs.get(), 1)
  assert.deepEqual(s.loadDisplayConfig().monitors["Marca Y"].scale, 1.25)
})

test("el sondeo de monitores lo comparten sus usuarios y para con el último", async () => {
  const s = await arrancar({ disco: {} })
  let refresco = 60
  sistema.responder = (argv) => argv[1] === "monitors"
    ? JSON.stringify([{ name: "DP-1", width: 1920, height: 1080, refreshRate: refresco, availableModes: [] }]) : ""
  let avisos = 0
  s.monitors.subscribe(() => avisos++)
  const consultas = () => ejecutados.filter((a) => a[1] === "monitors").length
  vencer(); await turno()
  ejecutados.length = 0

  s.acquirePoll(); s.acquirePoll(); await turno()
  assert.equal(consultas(), 1)
  vencer(); await turno()
  assert.deepEqual([consultas(), avisos], [2, 1], "sin cambios no se vuelve a publicar")
  s.releasePoll()
  refresco = 144
  vencer(); await turno()
  assert.deepEqual([consultas(), avisos, s.monitors.get()[0].refreshRate], [3, 2, 144])
  s.releasePoll(); s.releasePoll()
  vencer(); await turno()
  assert.equal(consultas(), 3)

  sistema.responder = () => "no es json"
  s.refreshMonitors(); await turno()
  assert.equal(s.monitors.get()[0].refreshRate, 144, "una respuesta ilegible conserva lo anterior")
})

test("un arrastre escribe display.json una sola vez, al asentarse; «ya» no espera", async () => {
  const s = await arrancar({ disco: { brightness: 0.5 } })
  vencer(); await turno()
  const guardado = () => disco().brightness
  brillo.poner(0.2); s.saveDisplayConfig()
  brillo.poner(0.3); s.saveDisplayConfig()
  assert.equal(guardado(), 0.5, "todavía no ha vencido la espera")
  vencer()
  assert.equal(guardado(), 0.3)

  brillo.poner(0.4); s.saveDisplayConfig(); s.saveDisplayConfigNow()
  assert.equal(guardado(), 0.4)
  ficheros.set(DISPLAY, JSON.stringify({ brightness: "intacto" }))
  vencer()
  assert.equal(guardado(), "intacto", "la espera pendiente quedó cancelada")
})

test("una respuesta incompatible conserva los monitores; los campos opcionales pueden faltar", async () => {
  const s = await arrancar({ disco: {} })
  const monitor = { name: "DP-8", width: 1920, height: 1080, refreshRate: 120, availableModes: [null, "1920x1080@120Hz"] }
  const sondear = async (salida: unknown) => {
    sistema.responder = () => JSON.stringify(salida)
    s.refreshMonitors()
    await turno()
  }
  await sondear([monitor])
  const anterior = s.monitors.get()
  assert.equal(anterior[0].scale, 1)
  assert.deepEqual(anterior[0].availableModes, ["1920x1080@120Hz"])
  await sondear({ monitores: [monitor] })
  await sondear([{ name: "DP-8", refreshRate: "120Hz" }])
  assert.equal(s.monitors.get(), anterior)
  await sondear([])
  assert.deepEqual(s.monitors.get(), [])
})

test("guardar display.json migra el apunte antiguo y conserva extensiones desconocidas", async () => {
  const s = await arrancar({ disco: {
    brightnessWindow: { key: "20:00-21:00|25", before: 0.6 },
    extension: true,
    global: { vrrMode: "antiguo", allowTearing: "no", opcionPosterior: 4 },
    monitors: { Panel: { mode: 10, scale: 1.5, futura: "xyz" } },
  } })
  const config = s.loadDisplayConfig()
  assert.deepEqual(config.franjasPendientes, {
    "20:00-21:00": { brightness: { antes: 0.6, aplicado: 0.25 } },
  })
  assert.deepEqual(config.monitors.Panel, { scale: 1.5 })
  assert.equal(config.global.vrrMode, 0)
  assert.equal(config.global.allowTearing, false)
  s.saveMonitorPref("Panel", { scale: 1.25 })
  const guardado = JSON.parse(ficheros.get(DISPLAY)!)
  assert.equal(guardado.extension, true)
  assert.equal(guardado.global.opcionPosterior, 4)
  assert.equal(guardado.monitors.Panel.futura, "xyz")
  assert.equal(guardado.monitors.Panel.scale, 1.25)
  assert.equal("brightnessWindow" in guardado, false)
})
