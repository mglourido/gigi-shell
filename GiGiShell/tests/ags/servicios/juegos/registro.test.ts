// El registro de juegos vive de las señales de AstalHyprland: qué se reconoce, cuánto dura el
// reconocimiento y qué se suelta al cerrar la ventana o apagar «Detectar juegos».
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, relojes, simular, vencer } from "../energia/_falsos.ts"

/** createState de AGS: el accessor admite además una función derivada. */
function estado<T>(inicial: T) {
  const [leer, poner] = createState(inicial)
  const acceso = Object.assign((fn?: (v: T) => unknown) => (fn ? { get: () => fn(leer.get()) } : leer.get()), leer)
  return [acceso, poner] as const
}

function senales() {
  const oyentes = new Map<number, [string, (...a: any[]) => void]>()
  let id = 0
  return {
    oyentes,
    connect(senal: string, fn: (...a: any[]) => void) { oyentes.set(++id, [senal, fn]); return id },
    disconnect(i: number) { oyentes.delete(i) },
    emitir(senal: string, ...args: unknown[]) {
      for (const [s, fn] of [...oyentes.values()]) if (s === senal) fn(this, ...args)
    },
  }
}

const ventana = (address: string, clase: string, extra: object = {}) =>
  Object.assign(senales(), { address, class: clase, title: clase || "ventana", pid: null as number | null, ...extra })

const inicial = ventana("a1", "steam_app_1")
const vivas = [inicial]
const hypr = Object.assign(senales(), { focusedClient: null as any, get_clients: () => vivas })
const [escanerJuegos, fijarEscaner] = estado(true)

simular({
  "gi://AstalHyprland": { default: { get_default: () => hypr } },
  "gi://GLib": { default: GLib },
  ags: { createState: estado },
  "../../modulos/ajustes/preferences": { escanerJuegos },
  "../aplicaciones/entradasEscritorio": { obtenerEntradaEscritorio: () => null },
})
const r = await import("../../../../ags/servicios/juegos/registro.ts")

const clases = () => r.clientesJuego.get().map((c: any) => c.class)
const abrir = (v: ReturnType<typeof ventana>) => { vivas.push(v); hypr.emitir("client-added", v) }
const cerrar = (v: ReturnType<typeof ventana>) => hypr.emitir("client-removed", v.address)

r.iniciarRegistroJuegos()

test("siembra lo que ya estaba abierto y sigue altas, foco y bajas", () => {
  assert.deepEqual(clases(), ["steam_app_1"])
  assert.equal(r.hayJuegosAbiertos.get(), true)
  const editor = ventana("b2", "kitty")
  abrir(editor)
  assert.deepEqual(clases(), ["steam_app_1"])

  hypr.focusedClient = { address: "0xA1" }
  hypr.emitir("event", "activewindow")
  assert.equal(r.clienteJuegoEnFoco.get(), "a1")
  assert.equal(r.esClienteRegistradoComoJuego({ address: "0xA1" }), true)
  hypr.focusedClient = editor
  hypr.emitir("event", "workspacev2")
  assert.equal(r.clienteJuegoEnFoco.get(), null)

  cerrar(inicial)
  assert.deepEqual(clases(), [])
  assert.equal(inicial.oyentes.size, 0)
  cerrar(editor)
})

test("un juego reconocido lo sigue siendo al salir de pantalla completa", () => {
  const v = ventana("c3", "desconocida", { fullscreen: 0 })
  abrir(v)
  assert.deepEqual(clases(), [])
  v.fullscreen = 2
  v.emitir("notify::fullscreen")
  assert.deepEqual(clases(), ["desconocida"])
  v.fullscreen = 0
  v.emitir("notify::fullscreen")
  assert.deepEqual(clases(), ["desconocida"])
  cerrar(v)
})

test("un título de instalador que llega tarde sí lo desmiente", () => {
  const v = ventana("d4", "steam_proton", { title: "" })
  abrir(v)
  assert.deepEqual(clases(), ["steam_proton"])
  v.title = "Programa Setup"
  v.emitir("notify::title")
  assert.deepEqual(clases(), [])
  cerrar(v)
})

test("una ventana que nace sin clase se reintenta, y al cerrarla se cancela", () => {
  const v = ventana("e5", "")
  abrir(v)
  assert.equal(relojes.size, 1)
  v.class = "steam_app_5"
  vencer()
  assert.deepEqual(clases(), ["steam_app_5"])
  cerrar(v)

  const otra = ventana("f6", "")
  abrir(otra)
  cerrar(otra)
  assert.equal(relojes.size, 0)
})

test("apagar el escáner suelta señales y juegos; encenderlo reevalúa lo abierto", () => {
  const juego = ventana("a7", "steam_app_7")
  abrir(juego)
  fijarEscaner(false)
  assert.deepEqual(clases(), [])
  assert.equal(juego.oyentes.size, 0)
  assert.equal(r.esClienteRegistradoComoJuego(juego), false)
  // El auto-DND sigue necesitando los avisos de ventana aunque no haya detección.
  const antes = r.revisionVentanas.get()
  const nueva = ventana("b8", "steam_app_8")
  abrir(nueva)
  assert.ok(r.revisionVentanas.get() > antes)
  assert.equal(nueva.oyentes.size, 0)

  fijarEscaner(true)
  assert.deepEqual(clases().sort(), ["steam_app_7", "steam_app_8"])
  assert.equal(juego.oyentes.size, 3)
  cerrar(juego)
  cerrar(nueva)
})
