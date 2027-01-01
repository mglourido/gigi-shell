// Estado del panel de Orion: en qué sección abre, qué hace la búsqueda y cuándo se cierra solo.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, GLib, simular, sistema, turno } from "../../servicios/energia/_falsos.ts"

const [orionAppsDefault, setAppsDefault] = createState(false)
const [orionRecordarUltimaSeccion, setRecordar] = createState(false)
const [juego, setJuego] = createState<object | null>(null)
let evento: (o: unknown, n: string, d: string) => void = () => {}
let resuelto: any = { results: [] }
let ejecutables: (ext: string) => void = () => {}
let rutas: () => void = () => {}
const consultas: string[] = []
simular({
  ags: { createState }, "ags/process": { execAsync }, "gi://GLib": { default: GLib },
  "./search": { resolveSearch: (q: string, s: string) => { consultas.push(`${s}:${q}`); return resuelto } },
  "../ajustes/preferences": { orionAppsDefault, orionRecordarUltimaSeccion },
  "gi://AstalHyprland": { default: { get_default: () => ({ connect: (s: string, f: any) => { if (s === "event") evento = f } }) } },
  "../../servicios/juegos/registro": { clienteJuegoEnFoco: juego },
  "../../servicios/juegos/cierreRofi": { escritorioTieneJuego: (d: string) => d === "juego" },
  "./data/ejecutables": { alActualizarEjecutables: (f: any) => { ejecutables = f } },
  "./data/ejecutables.modelo": { separarConsulta: (q: string) => (q.startsWith(".py ") ? { ext: "py" } : null) },
  "./data/rutas": { alActualizarRutas: (f: any) => { rutas = f } },
  "./data/rutas.modelo": { esConsultaRuta: (q: string) => q.startsWith("/") },
})
const m = await import("../../../../ags/modulos/orion/state.ts")
const fila = (extra: object = {}) => ({ id: "i", title: "T", action: () => {}, ...extra })

beforeEach(() => {
  setJuego(null); setRecordar(false); setAppsDefault(false)
  m.setOrionVisible(false); m.descartarSuspension()
  m.showPanel(); m.hidePanel(); m.finalizarCierrePanel()
  resuelto = { results: [] }; ejecutados.length = 0; consultas.length = 0
  sistema.responder = () => ""
})

test("sección al abrir: inicio, apps o la última, según preferencias", () => {
  m.showPanel()
  assert.equal(m.activeSection.get(), "inicio")
  m.hidePanel(); setAppsDefault(true); m.showPanel()
  assert.equal(m.activeSection.get(), "apps")
  setRecordar(true); m.setSection("rice"); m.togglePanel(); m.finalizarCierrePanel(); m.togglePanel()
  assert.equal(m.activeSection.get(), "rice")
  setRecordar(false); m.hidePanel(); setRecordar(true); m.showPanel()
  assert.equal(m.activeSection.get(), "apps", "al apagar la opción se olvida")
})

test("buscar lleva a resultados y borrar la consulta devuelve donde se estaba", () => {
  m.showPanel(); m.setSection("keybinds")
  resuelto = { results: [fila()] }
  m.setQuery("x")
  assert.deepEqual([m.activeSection.get(), consultas, m.searchResults.get().length], ["reactivo", ["keybinds:x"], 1])
  assert.equal(m.rightPanelVisible.get(), false)
  m.setQuery("xy")
  m.setQuery("  ")
  assert.deepEqual([m.activeSection.get(), m.searchResults.get()], ["keybinds", []])
  resuelto = { inline: true, results: [fila()] }
  m.setQuery("y")
  assert.deepEqual([m.activeSection.get(), m.searchResults.get()], ["keybinds", []])
})

test("el primer resultado rellena el panel derecho: app o carpeta", () => {
  m.showPanel()
  let lanzado = 0
  resuelto = { results: [fila({ meta: { exec: "/usr/bin/cosa --x" }, action: () => lanzado++ })] }
  m.setQuery("cosa")
  const app = m.rightPanelApp.get()!
  assert.deepEqual([m.rightPanelVisible.get(), app.execName, app.appId, app.iconName],
    [true, "cosa", "i", "application-x-executable"])
  app.launch()
  assert.equal(lanzado, 1)
  resuelto = { results: [fila({ meta: { rutaCarpeta: "/d", carpetaActual: "1" } })] }
  m.setQuery("/d")
  const carpeta = m.rightPanelApp.get()!
  assert.deepEqual([carpeta.rutaCarpeta, carpeta.carpetaActual, carpeta.iconName, carpeta.execRaw], ["/d", true, "folder", ""])
})

test("los escaneos que terminan repiten la búsqueda que los pidió", () => {
  m.showPanel()
  m.setQuery(".py a"); consultas.length = 0
  ejecutables("sh"); rutas()
  assert.equal(consultas.length, 0)
  ejecutables("py")
  assert.equal(consultas.length, 1)
  m.setQuery("/x"); consultas.length = 0
  rutas()
  assert.equal(consultas.length, 1)
  m.hidePanel(); consultas.length = 0
  rutas()
  assert.equal(consultas.length, 0)
})

test("suspender para un diálogo y reanudar tal cual, o soltando la app", () => {
  assert.equal(m.suspenderPanel(), false)
  m.showPanel()
  resuelto = { results: [fila({ meta: { exec: "c" } })] }
  m.setQuery("c")
  assert.equal(m.suspenderPanel(), true)
  assert.deepEqual([m.orionVisible.get(), m.panelSuspendido()], [false, true])
  m.finalizarCierrePanel()
  m.reanudarPanel()
  assert.deepEqual([m.orionVisible.get(), m.searchQuery.get(), m.activeSection.get(), m.rightPanelVisible.get()],
    [true, "c", "reactivo", true])
  m.suspenderPanel(); consultas.length = 0
  m.reanudarPanel({ soltarApp: true, consulta: "nueva" })
  assert.deepEqual(consultas, ["reactivo:nueva"])
  m.suspenderPanel()
  m.reanudarPanel({ soltarApp: true, consulta: "" })
  assert.deepEqual([m.searchQuery.get(), m.rightPanelApp.get()], ["", null])
  m.suspenderPanel(); m.descartarSuspension()
  m.reanudarPanel()
  assert.deepEqual([m.orionVisible.get(), m.searchQuery.get()], [false, ""])
})

test("avisa de los cambios de sección hasta que se da de baja", () => {
  const vistas: string[] = []
  const baja = m.onSectionChange((s) => vistas.push(s))
  m.setSection("rice"); baja(); baja(); m.setSection("apps")
  assert.deepEqual(vistas, ["rice"])
})

test("se cierra si un juego toma el foco o se cambia a su escritorio", () => {
  m.showPanel(); setJuego({})
  assert.equal(m.orionVisible.get(), false)
  setJuego(null); m.showPanel()
  evento(null, "workspacev2", "normal")
  assert.equal(m.orionVisible.get(), true)
  evento(null, "workspacev2", "juego")
  assert.equal(m.orionVisible.get(), false)
  setJuego({}); m.showPanel(); setJuego(null); setJuego({})
  evento(null, "workspacev2", "juego")
  assert.equal(m.orionVisible.get(), true, "abierto sobre un juego no se cierra por él")
})

test("rofi y Orion no conviven: abrir uno cierra el otro", async () => {
  m.showPanel()
  evento(null, "openlayer", "rofi"); await turno()
  assert.deepEqual(ejecutados, [["/falso/casa/.config/hypr/scripts/rofi-control.sh", "abierto", "apps"]])
  assert.equal(m.orionVisible.get(), false)
  m.showPanel()
  assert.deepEqual(ejecutados.at(-1), ["/falso/casa/.config/hypr/scripts/rofi-control.sh", "cerrar", "apps"])
  evento(null, "closelayer", "rofi"); ejecutados.length = 0
  evento(null, "openlayer", "otra-capa"); evento(null, "activewindow", "rofi")
  assert.deepEqual([ejecutados, m.orionVisible.get()], [[], true], "solo cuenta que se abra la capa de rofi")
  m.hidePanel(); m.showPanel()
  assert.deepEqual(ejecutados, [])
  sistema.responder = () => Promise.reject(new Error("no es el lanzador"))
  evento(null, "openlayer", "rofi"); await turno(); await turno()
  assert.equal(m.orionVisible.get(), true, "otro menú de rofi no cierra Orion")
})
