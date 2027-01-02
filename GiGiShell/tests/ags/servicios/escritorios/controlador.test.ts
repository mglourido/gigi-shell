// Las señales de AstalHyprland que comparten las barras, y lo que cuelga de ellas: pantalla
// completa por salida y el aviso de la mascota.
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

function senales<T extends object>(extra: T) {
  const oyentes = new Map<number, [string, (...a: any[]) => void]>()
  let id = 0
  return Object.assign(extra, {
    oyentes,
    connect(s: string, fn: (...a: any[]) => void) { oyentes.set(++id, [s, fn]); return id },
    disconnect(i: number) { oyentes.delete(i) },
    emitir(s: string, ...args: unknown[]) { for (const [n, fn] of [...oyentes.values()]) if (n === s) fn(null, ...args) },
  })
}
const monitor = (name: string, x: number, id: number) => senales({ name, x, y: 0, activeWorkspace: { id } })
const izquierda = monitor("DP-1", 0, 1), derecha = monitor("DP-2", 1920, 2)
const clientes: any[] = []
const hypr = senales({
  focusedClient: null as any,
  get_monitors: () => [izquierda, derecha],
  get_monitor_by_name: (n: string) => [izquierda, derecha].find((m) => m.name === n),
  get_clients: () => clientes,
})
simular({ "gi://AstalHyprland": { default: { get_default: () => hypr } } })
const c = await import("../../../../ags/servicios/escritorios/controlador.ts")
const pc = await import("../../../../ags/servicios/escritorios/pantallaCompleta.ts")
const mascota = await import("../../../../ags/modulos/mascotas/estado/monitorActividad.ts")

const gdk = (conector: string | null, x = 0) =>
  ({ get_connector: () => conector, get_geometry: () => ({ x, y: 0 }) }) as any

test("una sola conexión para todos los suscriptores y nada retenido al irse el último", () => {
  let a = 0, b = 0
  const dejarA = c.suscribirDatosEscritorios(() => a++)
  const conexiones = hypr.oyentes.size
  const dejarB = c.suscribirDatosEscritorios(() => b++)
  assert.equal(hypr.oyentes.size, conexiones)
  assert.deepEqual([a, b], [1, 1])

  for (const s of ["notify::clients", "floating", "client-moved"]) hypr.emitir(s)
  hypr.emitir("event", "fullscreen")
  hypr.emitir("event", "activewindow")
  izquierda.emitir("notify::active-workspace")
  assert.equal(a, 6)

  // Mientras se reordena, la barra no se repinta con estados intermedios.
  c.iniciarOperacionEscritorios()
  hypr.emitir("notify::clients")
  assert.equal(a, 6)
  c.terminarOperacionEscritorios()
  assert.equal(a, 7)

  dejarA(); dejarB()
  assert.deepEqual([hypr.oyentes.size, izquierda.oyentes.size, derecha.oyentes.size], [0, 0, 0])
})

test("un suscriptor que falla no deja a los demás sin aviso", () => {
  console.error = () => {}
  let n = 0
  let fallar = false
  const dejar1 = c.suscribirDatosEscritorios(() => { if (fallar) throw new Error("x") })
  const dejar2 = c.suscribirDatosEscritorios(() => n++)
  fallar = true
  hypr.emitir("notify::workspaces")
  assert.equal(n, 2)
  dejar1(); dejar2()
})

test("una actualización inicial fallida libera las señales y permite suscribirse de nuevo", () => {
  assert.throws(() => c.suscribirDatosEscritorios(() => { throw new Error("inicial") }))
  assert.deepEqual([hypr.oyentes.size, izquierda.oyentes.size, derecha.oyentes.size], [0, 0, 0])
  let avisos = 0
  const dejar = c.suscribirDatosEscritorios(() => avisos++)
  hypr.emitir("notify::clients")
  assert.equal(avisos, 2)
  dejar()
})

test("pantalla completa: solo la real, en el escritorio visible de esa salida", () => {
  const vistos: boolean[] = []
  const dejar = pc.suscribirPantallaCompleta(gdk("DP-1"), (v) => vistos.push(v))
  clientes.push({ workspace: { id: 1 }, fullscreen: 1 }, { workspace: { id: 2 }, fullscreen: 2 }, { workspace: null })
  hypr.emitir("event", "fullscreen")
  assert.deepEqual(vistos, [false])
  assert.equal(pc.hayPantallaCompleta(gdk("DP-2")), true)
  // Sin conector se identifica por posición.
  assert.equal(pc.hayPantallaCompleta(gdk(null, 1920)), true)
  assert.equal(pc.hayPantallaCompleta(gdk("HDMI-9", 5000)), false)
  clientes[0].fullscreen = 2
  hypr.emitir("event", "fullscreen")
  assert.deepEqual(vistos, [false, true])
  dejar()
})

test("la mascota sale cuando no hay ventana enfocada en el escritorio de su salida", () => {
  hypr.focusedClient = { workspace: { id: 1 } }
  assert.equal(mascota.debeMostrarMascotaEnMonitor(gdk("DP-1")), false)
  assert.equal(mascota.debeMostrarMascotaEnMonitor(gdk("DP-2", 1920)), true)
  hypr.focusedClient = null
  assert.equal(mascota.debeMostrarMascotaEnMonitor(gdk("DP-1")), true)
})
