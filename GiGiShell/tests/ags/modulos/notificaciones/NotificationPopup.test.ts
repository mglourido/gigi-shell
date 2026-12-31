// El camino de entrada de una notificación hasta el popup: «No molestar», la ráfaga que se resume,
// lo acumulado al despertar y el hueco que se deja bajo los paneles abiertos.
import assert from "node:assert/strict"
import test, { mock } from "node:test"
import { createState, limpiezas, prop } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { avanzar, ponerReloj } from "../../_reloj.ts"
import { sinRestos } from "../_dobles.ts"

mock.timers.enable({ apis: ["Date"], now: 1_000_000 })

const popups: any[] = []
const pila = { reinicios: 0, descartes: 0, margen: 0 }
const [panelNotificaciones, ponerPanelNotificaciones] = createState(false)
const [ajustesRapidos, ponerAjustesRapidos] = createState(false)
const [autoOcultar, ponerAutoOcultar] = createState(false)
const [barraVisible, ponerBarraVisible] = createState(false)
const [hayPopups] = createState(false)
const [ocultos] = createState(false)
const ventanas: Record<string, { visible: boolean; get_height: () => number }> = {}
let permitida = true
let despertar: () => void
let notificado: (d: unknown, id: number, reemplaza: boolean) => void
const daemon = {
  dontDisturb: false,
  entrantes: new Map<number, any>(),
  get_notification: (id: number) => daemon.entrantes.get(id) ?? null,
  connect: (_s: string, fn: typeof notificado) => { notificado = fn },
}
const nombreNuestro: string[] = []

const salidas: unknown[] = []
let modulo: any
let ventana: any
if (!sinAgs) {
  ponerReloj()
  modulo = await cargarTsx("ags/modulos/notificaciones/NotificationPopup.tsx", {
    dobles: {
      "ags/gtk4/app": { default: { get_window: (n: string) => ventanas[n] } },
      "gi://AstalNotifd": { default: { get_default: () => daemon } },
      "ags/estado/shell": { quickSettingsVisible: ajustesRapidos },
      "ags/estado/visibilidadBarra": { obtenerControlVisibilidadBarra: () => ({ visible: barraVisible }) },
      "ags/modulos/ajustes/preferences": { barAutoHideEnabled: autoOcultar, clasesFondoShell: (c: string) => [c] },
      "ags/modulos/notificaciones/store": { notifPanelVisible: panelNotificaciones },
      "ags/utilidades/inputRegion": { clipWindowInputToContent: () => {} },
      "ags/modulos/notificaciones/procesamiento/desdeAstal": { desdeAstal: (n: any) => n },
      "ags/modulos/notificaciones/procesamiento/ingesta": { ingest: (n: any) => (n.descartar ? null : n) },
      "ags/modulos/notificaciones/procesamiento/drenado": { drenarPendientes: function drenar() {} },
      "ags/modulos/notificaciones/daemon/comprobacion": {
        alSerNuestroElNombre: (fn: Function) => { nombreNuestro.push(fn.name) },
      },
      "ags/modulos/notificaciones/daemon/copiaAstal": { purgarCopiasHuerfanas: function purgar() {} },
      "ags/modulos/notificaciones/autoDnd/watcher": { notificacionPermitida: () => permitida },
      "ags/modulos/notificaciones/popup/ocultacionCaptura": { popupsOcultosPorCaptura: ocultos },
      "ags/modulos/notificaciones/popup/pila": {
        agregarPopup: (n: any) => { popups.push(n) },
        reiniciarPilaPorRafaga: () => { pila.reinicios++ },
        descartarTodosLosPopups: () => { pila.descartes++ },
        actualizarMargenPila: (m: number) => { pila.margen = m },
        configurarPilaPopups: (c: unknown, m: unknown) => { salidas.push(m) }, hayPopups,
        ANCHO_VENTANA_POPUP: 360, ESPACIADO_VENTANA_POPUP: 8,
      },
    },
  })
  const { iniciarRecepcionNotificaciones } = await import(
    "../../../../ags/modulos/notificaciones/procesamiento/recepcion.ts"
  )
  iniciarRecepcionNotificaciones(modulo.gestionarPopupEntrante, () => false)
  iniciarRecepcionNotificaciones(modulo.gestionarPopupEntrante, () => false)
  despertar = modulo.abrirVentanaReanudacion
  ventana = modulo.default({})
}

let id = 0
function llega(extra: object = {}) {
  const n = { id: ++id, urgency: 1, appName: "App", summary: `aviso ${id}`, body: "", actions: [], ...extra }
  daemon.entrantes.set(n.id, n)
  notificado(daemon, n.id, false)
  return n
}
/** Vacía los popups y deja pasar la ventana de ráfaga. */
async function limpiar() {
  await avanzar(20_000)
  mock.timers.tick(20_000)
  popups.length = 0
  pila.reinicios = 0
  permitida = true
  daemon.dontDisturb = false
}
const margen = () => prop(ventana, "marginTop")

test("al iniciar la recepción se engancha el drenado y la purga para cuando el nombre D-Bus sea nuestro", { skip: sinAgs }, () => {
  assert.deepEqual(nombreNuestro, ["drenar", "purgar"])
})

test("«No molestar», la regla automática y una ingesta descartada no sacan popup", { skip: sinAgs }, async () => {
  await limpiar()
  daemon.dontDisturb = true
  llega()
  daemon.dontDisturb = false
  permitida = false
  llega()
  permitida = true
  llega({ descartar: true })
  notificado(daemon, 9999, false)
  assert.deepEqual(popups, [])
  const n = llega()
  assert.deepEqual(popups, [n])
})

test("un fallo con una notificación no deja mudas las siguientes", { skip: sinAgs }, async (t) => {
  await limpiar()
  const error = t.mock.method(console, "error", () => {})
  daemon.entrantes.set(500, { get urgency(): number { throw new Error("rota") } })
  notificado(daemon, 500, false)
  assert.equal(error.mock.callCount(), 1)
  llega()
  assert.equal(popups.length, 1)
})

test("más de 20 seguidas se resumen en un solo popup; las críticas pasan igual", { skip: sinAgs }, async () => {
  await limpiar()
  for (let i = 0; i < 20; i++) llega()
  assert.equal(popups.length, 20)
  for (let i = 0; i < 10; i++) llega()
  assert.equal(popups.length, 20)
  assert.equal(pila.reinicios, 1)
  const critica = llega({ urgency: 2 })
  assert.equal(popups.at(-1), critica)
  await avanzar(1200)
  assert.equal(popups.at(-1).summary, "Muchas notificaciones nuevas")
  assert.match(popups.at(-1).body, /Han llegado 30 /)
  assert.ok(popups.at(-1).id < 0)
})

test("al despertar lo corriente se junta en un resumen; lo crítico y lo que tiene botones no espera", { skip: sinAgs }, async () => {
  await limpiar()
  despertar()
  llega()
  llega({ urgency: 0 })
  const critica = llega({ urgency: 2 })
  const conBoton = llega({ actions: [{ id: "abrir", label: "Abrir" }] })
  assert.deepEqual(popups, [critica, conBoton])
  await avanzar(10_000)
  assert.equal(popups.at(-1).summary, "Avisos al volver de la suspensión")
  assert.match(popups.at(-1).body, /Han llegado 2 /)

  await limpiar()
  despertar()
  const sola = llega()
  await avanzar(10_000)
  assert.deepEqual(popups, [sola], "con una sola no hace falta resumir")
  await limpiar()
  despertar()
  await avanzar(10_000)
  assert.deepEqual(popups, [])
})

test("el margen superior deja libre el panel abierto, y la barra oculta solo cuenta con auto-ocultado", { skip: sinAgs }, async () => {
  assert.equal(margen(), 16)
  ponerBarraVisible(true)
  assert.equal(margen(), 16)
  ponerAutoOcultar(true)
  assert.equal(margen(), 54)
  assert.equal(pila.margen, 54)

  ventanas["quick-settings"] = { visible: true, get_height: () => 400 }
  ponerAjustesRapidos(true)
  await avanzar(80)
  assert.equal(margen(), 38 + 400 + 10)
  ventanas["quick-settings"] = { visible: true, get_height: () => 0 }
  ponerAutoOcultar(false)
  await avanzar(80)
  assert.equal(margen(), 260 + 10, "sin altura conocida se usa una de reserva")
  ponerAjustesRapidos(false)
  assert.equal(margen(), 16)
})

test("abrir el panel de notificaciones descarta los popups", { skip: sinAgs }, () => {
  pila.descartes = 0
  ponerPanelNotificaciones(true)
  assert.equal(pila.descartes, 1)
  ponerPanelNotificaciones(false)
  assert.equal(pila.descartes, 1)
})

test("al quitarse el monitor de los popups vuelven al que queda", { skip: sinAgs }, () => {
  limpiezas.length = 0
  salidas.length = 0
  const segundo = { id: 2 }
  modulo.default(segundo)
  assert.deepEqual(salidas, [segundo])
  limpiezas.pop()!()
  assert.equal(salidas.length, 2, "se reconfigura la pila en la salida que queda")
  assert.notEqual(salidas[1], segundo)
})

test("los avisos de un monitor que se va no dejan suscripciones ni temporizadores", { skip: sinAgs }, () => {
  sinRestos(() => modulo.default({}))
})
