// La barra: autoocultado (entrada, salida, paneles, menús), ocultarla con el atajo, pantalla completa,
// aviso de batería, qué indicador monta cada interruptor de Ajustes y que al destruirla no quede nada.
import assert from "node:assert/strict"
import test, { mock } from "node:test"
import { arbol, createState, pulsar, tiene, valor } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { anotado, desmontar, deTipo, espia } from "../_dobles.ts"

mock.timers.enable({ apis: ["setTimeout", "Date"], now: 100_000 })

let suscripciones = 0
const estado = <T>(inicial: T) => {
  const [leer, poner] = createState(inicial)
  const suscribir = leer.subscribe
  leer.subscribe = (fn: () => void) => { suscripciones++; const baja = suscribir(fn); return () => { suscripciones--; baja() } }
  return Object.assign(leer, { poner })
}
const autoOcultar = estado(true)
const panel = estado(false)
const tecla = estado(0)
const falsa = estado(false)
const avisoBateria = estado(false)
const ahorro = estado(false)
const interruptores = {
  workspacesBarEnabled: estado(true), spotifyBarEnabled: estado(true), trayBarEnabled: estado(true),
  updatesMonitorEnabled: estado(true), screencastIndicatorEnabled: estado(true), notificationBarEnabled: estado(true),
  networkBarEnabled: estado(true), batteryBarEnabled: estado(true), micIndicatorEnabled: estado(true),
}
const cpuRam = estado(false)
const spotifySuspendido = estado(false)
const camara = estado(false)
const gestos = estado(false)
const gaming = estado(false)
const dispositivos = estado({ tecladoVirtual: false })
let pantallaCompleta: (v: boolean) => void = () => {}
let interaccionEscritorios: any
let conPantallaCompleta = 0

const m = sinAgs ? null : await cargarTsx("ags/modulos/barra/Barra.tsx", {
  dobles: {
    "gi://AstalHyprland": { default: { get_default: () => ({ focusedMonitor: { name: "DP-X" } }) } },
    "ags/modulos/barra/funciones/estado": { cpuRamHabilitado: cpuRam },
    "ags/modulos/barra/escritorios/Escritorios": {
      default: (_m: unknown, _v: unknown, interaccion: unknown) => { interaccionEscritorios = interaccion },
    },
    "ags/modulos/barra/componentes/indicadorCapsula": { registrarCierreCapsula() {} },
    "ags/servicios/escritorios/pantallaCompleta": {
      suscribirPantallaCompleta: (_m: unknown, fn: (v: boolean) => void) => {
        pantallaCompleta = fn; conPantallaCompleta++; return () => { conPantallaCompleta-- }
      },
    },
    "ags/servicios/energia/powerState": {
      desactivarAhorroHastaReinicio: espia("sinAhorro"), powerSaveActive: ahorro, spotifyBarSuspended: spotifySuspendido,
    },
    "ags/servicios/energia/gamemode": { gamemodeActive: gaming, toggleGamemode: espia("gamemode") },
    "ags/servicios/juegos/iconos": { GLIFO_JUEGO: "J" },
    "ags/modulos/ajustes/preferences": { ...interruptores, barAutoHideEnabled: autoOcultar, fondoShell: estado("a") },
    "ags/servicios/camara/uso": { camaraEnUso: camara },
    "ags/servicios/gestos/estado": { gestosActivos: gestos },
    "ags/estado/shell": { anyPanelVisible: panel, alternarQuickSettings: espia("quickSettings"), solicitudAlternarBar: tecla },
    "ags/servicios/energia/suspensionFalsa": { suspensionFalsaActiva: falsa },
    "ags/servicios/dispositivos/service": { deviceSettings: dispositivos },
    "ags/servicios/energia/avisoBateriaBarra": { avisoBateriaBaja: avisoBateria },
  },
})

const visibilidades = sinAgs ? null : await import("../../../../ags/estado/visibilidadBarra.ts")

function montar(conector = "DP-X") {
  const monitor = { get_connector: () => conector, get_geometry: () => ({ x: 0, y: 0 }) }
  const [hotzone, barra] = m.default(monitor)
  const oculta = () => valor(barra.props.marginTop) !== 0
  const raton = barra.hijos.find((h: any) => h.tipo === "Gtk.EventControllerMotion")
  return {
    hotzone, barra, oculta, raton,
    // El lever de los sondeos (CPU/RAM, batería, red, volumen, reloj) de esta salida.
    refrescando: () => visibilidades.obtenerControlVisibilidadBarra(monitor).refrescar(),
    sensor: deTipo(hotzone, "Gtk.EventControllerMotion")[0],
    entrar: () => { raton.props.onEnter(0, 20); mock.timers.tick(200) },
    salir: () => { raton.props.onLeave(); mock.timers.tick(300) },
  }
}
const apagar = () => { desmontar(); autoOcultar.poner(true); panel.poner(false); falsa.poner(false); avisoBateria.poner(false) }

test("con autoocultado desaparece a los 2 s, vuelve al tocar el borde y se va al salir", { skip: sinAgs }, () => {
  const b = montar()
  assert.equal(b.oculta(), false)
  mock.timers.tick(2000)
  assert.equal(b.oculta(), true)
  assert.equal(b.hotzone.props.visible(), true)
  b.sensor.props.onEnter()
  mock.timers.tick(199)
  assert.equal(b.oculta(), true)
  mock.timers.tick(1)
  assert.equal(b.oculta(), false)
  assert.equal(b.hotzone.props.visible(), false)
  b.raton.props.onEnter(0, 20)
  mock.timers.tick(500)
  b.salir()
  assert.equal(b.oculta(), true)
  apagar()
})

test("no se esconde con un panel abierto ni si el puntero sale por arriba", { skip: sinAgs }, () => {
  const b = montar()
  mock.timers.tick(2000)
  panel.poner(true)
  mock.timers.tick(200)
  assert.equal(b.oculta(), false)
  b.entrar()
  b.salir()
  assert.equal(b.oculta(), false, "el panel la retiene")
  panel.poner(false)
  mock.timers.tick(1000)
  assert.equal(b.oculta(), true)

  b.entrar()
  mock.timers.tick(500)
  b.raton.props.onMotion(0, 3)
  b.salir()
  assert.equal(b.oculta(), false, "salir hacia el borde superior no la cierra")
  apagar()
})

test("sin autoocultado es una barra fija", { skip: sinAgs }, () => {
  autoOcultar.poner(false)
  const b = montar()
  mock.timers.tick(5000)
  assert.equal(b.oculta(), false)
  b.entrar()
  b.salir()
  assert.equal(b.oculta(), false)
  autoOcultar.poner(true)
  mock.timers.tick(1000)
  assert.equal(b.oculta(), true, "activarlo en caliente la retrae")
  apagar()
})

test("el atajo oculta y muestra solo la barra del monitor enfocado", { skip: sinAgs }, () => {
  autoOcultar.poner(false)
  const enfocada = montar("DP-X")
  const otra = montar("DP-Y")
  tecla.poner(1)
  assert.deepEqual([enfocada.oculta(), otra.oculta()], [true, false])
  assert.equal(enfocada.barra.props.visible(), false, "oculta a propósito: se desmapea")
  tecla.poner(2)
  assert.equal(enfocada.oculta(), false)
  assert.equal(enfocada.barra.props.visible(), true)
  apagar()
})

test("pantalla completa la esconde sin zona sensible; la suspensión falsa la desmapea", { skip: sinAgs }, () => {
  autoOcultar.poner(false)
  const b = montar()
  pantallaCompleta(true)
  assert.equal(b.oculta(), true)
  assert.equal(b.hotzone.props.visible(), false, "el juego no pierde su primera fila de píxeles")
  assert.equal(b.barra.props.visible(), false)
  ahorro.poner(true)
  assert.equal(b.barra.props.visible(), true, "en ahorro no se congela")
  ahorro.poner(false)
  pantallaCompleta(false)
  assert.equal(b.oculta(), false)
  falsa.poner(true)
  assert.equal(b.barra.props.visible(), false)
  falsa.poner(false)
  assert.equal(b.barra.props.visible(), true)
  apagar()
})

test("el aviso de batería baja la enseña aunque se hubiera ocultado con el atajo", { skip: sinAgs }, () => {
  autoOcultar.poner(false)
  const b = montar()
  tecla.poner(3)
  assert.equal(b.oculta(), true)
  avisoBateria.poner(true)
  assert.equal(b.oculta(), false)
  apagar()
})

test("el botón del sistema abre Quick Settings y sus modos se apagan desde ahí", { skip: sinAgs }, () => {
  const b = montar()
  const qs = arbol(b.barra).find((n) => n.tipo === "button" && tiene(n, "bar-pill-btn"))!
  anotado()
  pulsar(qs)
  assert.deepEqual(anotado().map((a) => a[0]), ["quickSettings"])
  const modos = arbol(qs).filter((n) => n.tipo === "IndicadorModo")
  assert.deepEqual(modos.map((n) => n.props.titulo), ["Modo ahorro", "Modo gaming"])
  for (const modo of modos) modo.props.alDesactivar()
  assert.deepEqual(anotado().map((a) => a[0]), ["sinAhorro", "gamemode"])
  apagar()
})

test("cada interruptor monta y desmonta SU indicador", { skip: sinAgs }, () => {
  const b = montar()
  const ranuras = arbol(b.barra).filter((n) => n.tipo === "RanuraCondicionalBarra")
  const nombre = (r: any) => r.props.construir()?.tipo
  const porIndicador = new Map(ranuras.map((r) => [nombre(r), r.props.estado]))
  const esperado: [string, ReturnType<typeof estado<boolean>>][] = [
    ["ReproduccionSpotify", interruptores.spotifyBarEnabled], ["BandejaSistema", interruptores.trayBarEnabled],
    ["Actualizaciones", interruptores.updatesMonitorEnabled], ["CapturaPantalla", interruptores.screencastIndicatorEnabled],
    ["BotonNotificaciones", interruptores.notificationBarEnabled], ["Red", interruptores.networkBarEnabled],
    ["Bateria", interruptores.batteryBarEnabled], ["Microfono", interruptores.micIndicatorEnabled],
    ["Camara", camara], ["Gestos", gestos], ["Recursos", cpuRam],
  ]
  for (const [indicador, interruptor] of esperado) {
    const ranura = porIndicador.get(indicador)
    assert.ok(ranura, `falta la ranura de ${indicador}`)
    const antes = interruptor()
    for (const v of [!antes, antes]) {
      interruptor.poner(v)
      assert.equal(valor(ranura), v, indicador)
    }
  }
  spotifySuspendido.poner(true)
  assert.equal(valor(porIndicador.get("ReproduccionSpotify")), false, "el ahorro lo quita")
  spotifySuspendido.poner(false)
  dispositivos.poner({ tecladoVirtual: true })
  assert.equal(valor(porIndicador.get("BotonTecladoVirtual")), true)
  assert.equal(ranuras.length, 13, "una ranura nueva necesita su línea aquí")
  apagar()
})

test("destruir la barra no deja suscripciones ni temporizadores que la muevan", { skip: sinAgs }, () => {
  const antes = suscripciones
  const b = montar()
  assert.ok(suscripciones > antes)
  desmontar()
  mock.timers.tick(5000)
  assert.equal(b.oculta(), false, "el temporizador de arranque quedó cancelado")
  assert.equal(conPantallaCompleta, 0)
  assert.equal(suscripciones, antes)
})

test("rozar el borde y apartarse antes de que baje no deja los sondeos encendidos", { skip: sinAgs }, () => {
  const b = montar()
  mock.timers.tick(2000)
  assert.equal(b.refrescando(), false, "retraída, no sondea")
  b.sensor.props.onEnter()
  mock.timers.tick(100)
  b.sensor.props.onLeave()
  mock.timers.tick(1000)
  assert.equal(b.oculta(), true)
  assert.equal(b.refrescando(), false, "sigue oculta y leyendo /proc cada pocos segundos")
  apagar()
})

test("al salir de la suspensión falsa la barra que se queda a la vista vuelve a refrescar", { skip: sinAgs }, () => {
  const b = montar()
  mock.timers.tick(2000)
  b.sensor.props.onEnter()
  mock.timers.tick(200)
  b.entrar()
  mock.timers.tick(500)
  // El puntero salió por el borde superior: la barra no se cierra.
  b.raton.props.onMotion(0, 3)
  b.salir()
  falsa.poner(true)
  assert.equal(b.refrescando(), false)
  falsa.poner(false)
  mock.timers.tick(1000)
  assert.equal(b.oculta(), false)
  assert.equal(b.refrescando(), true, "a la vista con el reloj, la red y el volumen congelados")
  apagar()
})

test("el renumerado pide el teclado en exclusiva hasta tenerlo y lo suelta al acabar", { skip: sinAgs }, () => {
  const b = montar()
  arbol(b.barra).filter((n) => n.tipo === "RanuraCondicionalBarra")
    .find((n) => { interaccionEscritorios = null; n.props.construir(); return interaccionEscritorios })
  const es = (modo: string) => assert.equal(valor(b.barra.props.keymode).toString(), `Astal.Keymode.${modo}`)
  const llegaElFoco = () => { b.barra.is_active = true; b.barra.senales.get("notify::is-active")[0]() }
  es("NONE")
  llegaElFoco()
  es("NONE")
  interaccionEscritorios.adquirirTeclado()
  es("EXCLUSIVE")
  llegaElFoco()
  es("ON_DEMAND")
  interaccionEscritorios.liberarTeclado()
  es("NONE")
  apagar()
})
