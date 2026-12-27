// La ventana de Orion: cada tecla, el clic fuera, la entrada y la salida animadas y los avisos
// de GTK cuando algo la muestra o la oculta por su cuenta.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, emitir, universal, widget } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { relojes, vencer } from "../../servicios/energia/_falsos.ts"
import { controladores, hondo } from "./_orion.ts"
import { sinRestos } from "../_dobles.ts"

const hecho: unknown[][] = []
const apunta = (nombre: string) => (...a: unknown[]) => { hecho.push([nombre, ...a]) }
const [orionVisible, ponerVisible] = createState(false)
const [activeSection, ponerSeccion] = createState("apps")
const [rightPanelVisible, ponerFicha] = createState(false)
let navegacion: any
const CODIGOS: Record<string, number> = {
  Escape: 0xff1b, Tab: 0xff09, ISO_Left_Tab: 0xfe20, Up: 0xff52, Down: 0xff54, Left: 0xff51, Right: 0xff53,
  Return: 0xff0d, KP_Enter: 0xff8d, Delete: 0xffff, BackSpace: 0xff08, Shift_L: 0xffe1,
}
// Lo que devuelve GDK para esas teclas (lo comprueba el contrato de Orion).
const UNICODE: Record<number, number> = { 0xff1b: 27, 0xff09: 9, 0xff0d: 13, 0xff08: 8, 0xffff: 127 }
const Gdk = universal("Gdk")
for (const [n, v] of Object.entries(CODIGOS)) Gdk[`KEY_${n}`] = v
Gdk.keyval_to_unicode = (k: number) => UNICODE[k] ?? (k < 0xff00 && k >= 0x20 ? k : 0)

let Orion: any
if (!sinAgs) {
  ;({ default: Orion } = await cargarTsx("ags/modulos/orion/Orion.tsx", {
    dobles: {
      "ags/gtk4": { Gtk: universal("Gtk"), Gdk, Astal: universal("Astal") },
      "ags/modulos/orion/state": {
        orionVisible, activeSection, rightPanelVisible,
        setOrionVisible: (v: boolean) => { hecho.push(["visible", v]); ponerVisible(v) },
        hidePanel: apunta("cerrar"), preparePanelOpen: apunta("preparar"), finalizarCierrePanel: apunta("finalizar"),
      },
      "ags/modulos/orion/components/shell/CentroComandos": { default: () => widget("CentroComandos") },
      "ags/modulos/orion/components/shell/SearchBar": { focusSearchAndType: apunta("teclear") },
      "ags/modulos/orion/components/shell/NavSections": {
        default: (p: any) => { navegacion = p.navegacion; return widget("NavSections") },
      },
      "ags/modulos/orion/components/sections/HomeSection": {
        SystemStats: () => widget("SystemStats"), FranjaInicio: () => widget("FranjaInicio"),
      },
      "ags/modulos/orion/components/shell/CornerCurve": { default: () => widget("Curva") },
      "ags/modulos/orion/components/shell/RightPanel": { default: () => widget("RightPanel") },
      "ags/utilidades/inputRegion": { clipWindowInputToContent: () => apunta("recortar") },
      "ags/modulos/ajustes/preferences": { clasesFondoShell: () => [] },
    },
  }))
}

const ventana = sinAgs ? null : Orion({})
// Sin superficie todavía, como en GTK antes de mapear: manda la altura del panel.
if (ventana) Object.assign(ventana, { get_height: () => 0, get_surface: () => null })
const panel = () => hondo(ventana).find((n) => n.clases.has("orion-wrapper"))
const teclas = () => controladores(ventana, "Gtk.EventControllerKey")
const limpiar = () => { hecho.length = 0 }
/** El JSX de mentira guarda el accessor tal cual: aquí se lee como lo vería GTK. */
const valor = (x: any) => typeof x?.get === "function" ? x.get() : x

/** Como GTK: primero el controlador en captura y, si no consume, el de burbuja. */
function pulsarTecla(tecla: string | number, modificadores = 0, controlador?: number): boolean {
  const k = typeof tecla === "number" ? tecla : CODIGOS[tecla] ?? tecla.codePointAt(0)!
  const lista = controlador === undefined ? teclas() : [teclas()[controlador]]
  return lista.some((c) => c.props.onKeyPressed(c, k, 0, modificadores) === true)
}

test("flechas, Tab y Enter llevan a la operación de cada sección", { skip: sinAgs }, () => {
  assert.equal(teclas().length, 2)
  let submenu = false
  for (const metodo of ["moverResultados", "moverVertical", "moverEnCuadricula", "entrarSubmenu", "salirSubmenu",
    "activarResultadoYEntrarSubmenu", "activarSeleccionado"]) {
    navegacion[metodo] = (...a: unknown[]) => { hecho.push([metodo, ...a]); return true }
  }
  navegacion.estaEnSubmenu = () => submenu
  const hace = (tecla: string, mods = 0) => {
    limpiar()
    assert.equal(pulsarTecla(tecla, mods, 0), true, tecla)
    return hecho.map((h) => h.join(" ")).join()
  }
  ponerSeccion("apps")
  const enRejilla: [string, number, string][] = [
    ["Tab", 0, "moverResultados 1"], ["Tab", 1, "moverResultados -1"], ["ISO_Left_Tab", 0, "moverResultados -1"],
    ["Up", 0, "moverEnCuadricula arriba"], ["Down", 0, "moverEnCuadricula abajo"],
    ["Right", 0, "moverEnCuadricula derecha"], ["Left", 0, "moverEnCuadricula izquierda"],
    ["Return", 0, "activarResultadoYEntrarSubmenu"], ["KP_Enter", 0, "activarResultadoYEntrarSubmenu"],
  ]
  for (const [tecla, mods, operacion] of enRejilla) assert.equal(hace(tecla, mods), operacion, tecla)
  submenu = true
  for (const [tecla, mods, operacion] of [["Tab", 0, "moverVertical 1"], ["Tab", 1, "moverVertical -1"],
    ["Up", 0, "moverVertical -1"], ["Down", 0, "moverVertical 1"], ["Right", 0, ""], ["Left", 0, "salirSubmenu"],
    ["Return", 0, "activarSeleccionado"]] as const) assert.equal(hace(tecla, mods), operacion, `submenú ${tecla}`)
  submenu = false
  ponerSeccion("reactivo")
  for (const [tecla, operacion] of [["Tab", "moverResultados 1"], ["Up", "moverVertical -1"],
    ["Down", "moverVertical 1"], ["Right", "entrarSubmenu"], ["Left", "salirSubmenu"],
    ["Return", "activarSeleccionado"]]) assert.equal(hace(tecla), operacion, `resultados ${tecla}`)

  // Con modificadores o fuera de esas secciones no se toca nada.
  limpiar()
  for (const mods of [4, 8, 0x4000000]) assert.equal(pulsarTecla("Down", mods, 0), false)
  assert.equal(pulsarTecla("a", 0, 0), false)
  ponerSeccion("inicio")
  assert.equal(pulsarTecla("Down", 0, 0), false)
  assert.deepEqual(hecho, [])
})

test("Escape cierra y teclear sin el foco en el buscador escribe en él", { skip: sinAgs }, () => {
  ponerSeccion("inicio")
  limpiar()
  assert.equal(pulsarTecla("Escape"), true)
  for (const c of ["a", "ñ", " "]) assert.equal(pulsarTecla(c), true)
  assert.deepEqual(hecho, [["cerrar"], ["teclear", "a"], ["teclear", "ñ"], ["teclear", " "]])
  limpiar()
  for (const mods of [4, 8, 0x4000000]) assert.equal(pulsarTecla("a", mods), false)
  // Teclas sin carácter: ni borrar ni suprimir meten un carácter de control en la búsqueda.
  for (const tecla of ["Delete", "BackSpace", "Shift_L", "Up"]) assert.equal(pulsarTecla(tecla), false, tecla)
  assert.deepEqual(hecho, [])
})

test("clic fuera del panel cierra; dentro, no", { skip: sinAgs }, () => {
  const clic = hondo(ventana).find((n) => n.tipo === "Gtk.GestureClick")
  const wrapper = panel()
  const raiz: any = { get_parent: () => null }
  let tocado: any = null
  raiz.pick = () => tocado
  clic.get_widget = () => raiz
  limpiar()
  tocado = { get_parent: () => wrapper }
  clic.props.onPressed(clic, 1, 10, 10)
  assert.deepEqual(hecho, [])
  tocado = { get_parent: () => raiz }
  clic.props.onPressed(clic, 1, 10, 10)
  tocado = null
  clic.props.onPressed(clic, 1, 10, 10)
  assert.deepEqual(hecho, [["cerrar"], ["cerrar"]])
})

function reloj() {
  const wrapper = panel()
  const ticks = new Map<number, (w: unknown, r: unknown) => boolean>()
  let id = 0, alto = 0
  wrapper.add_tick_callback = (f: any) => { ticks.set(++id, f); return id }
  wrapper.remove_tick_callback = (n: number) => { ticks.delete(n) }
  wrapper.get_height = () => alto
  return {
    wrapper, ticks,
    medir: (h: number) => { alto = h },
    tick(ms = 0) {
      for (const [n, f] of [...ticks]) if (!f(wrapper, { get_frame_time: () => ms * 1000 })) ticks.delete(n)
    },
    css: () => String(valor(wrapper.css)),
  }
}

test("abrir espera a tener medida y desliza; cerrar desmapea al acabar y limpia", { skip: sinAgs }, () => {
  const r = reloj()
  relojes.clear(); limpiar()
  assert.equal(valor(ventana.visible), false)
  ponerVisible(true)
  assert.equal(valor(ventana.visible), true)
  assert.match(r.css(), /opacity: 0/)
  r.tick(); r.medir(500); r.tick()
  assert.match(r.css(), /opacity: 0/)
  r.tick()
  assert.match(r.css(), /slide-in-dynamic[^]*translateY\(600px\)/)
  assert.equal(r.ticks.size, 0)
  vencer()
  assert.deepEqual(hecho, [["recortar"]])
  assert.equal(relojes.size, 0)

  limpiar()
  ponerVisible(false)
  assert.match(r.css(), /slide-out-dynamic/)
  r.tick(1000); r.tick(1200)
  assert.equal(valor(ventana.visible), true)
  r.tick(1300)
  assert.equal(valor(ventana.visible), true, "un fotograma más con el estado final")
  r.tick(1320)
  assert.deepEqual([valor(ventana.visible), r.ticks.size], [false, 0])
  assert.deepEqual(hecho, [])
  vencer()
  assert.deepEqual(hecho, [["finalizar"]])
})

test("sin fotogramas arranca por el techo; cerrar a media preparación no anima; reabrir cancela la salida", { skip: sinAgs }, () => {
  const r = reloj()
  relojes.clear(); limpiar()
  ponerVisible(true)
  vencer()
  assert.match(r.css(), /slide-in-dynamic/)
  ponerVisible(false)
  assert.equal(r.ticks.size, 1)
  ponerVisible(true)
  assert.equal(r.ticks.size, 1, "queda solo el de la entrada nueva")
  assert.match(r.css(), /opacity: 0/)
  relojes.clear()
  ponerVisible(true); ponerVisible(false)
  assert.equal(valor(ventana.visible), false)
  assert.equal(r.ticks.size, 0)
  vencer()
  assert.deepEqual(hecho.at(-1), ["finalizar"])
  assert.equal(relojes.size, 0, "no queda ningún temporizador")
})

test("si GTK la muestra u oculta por su cuenta, se pasa por el estado", { skip: sinAgs }, () => {
  relojes.clear(); limpiar()
  ventana.visible = true
  emitir(ventana, "notify::visible")
  assert.deepEqual(hecho, [["preparar"], ["visible", true]])
  limpiar()
  ventana.visible = false
  emitir(ventana, "notify::visible")
  assert.equal(valor(ventana.visible), true, "se remapea para poder animar la salida")
  assert.deepEqual(hecho, [["cerrar"]])
  ponerVisible(false)
  relojes.clear()
})

test("la ficha contextual cambia la reserva lateral y recalcula la región de clic", { skip: sinAgs }, () => {
  const separador = hondo(ventana).find((n) => n.clases.has("orion-panel-sep"))
  const reservas = hondo(ventana).filter((n) => n.clases.has("orion-balance"))
  limpiar()
  ponerFicha(true)
  assert.deepEqual([valor(separador.visible), valor(reservas[1].visible)], [true, false])
  ponerFicha(false)
  assert.deepEqual([valor(separador.visible), valor(reservas[1].visible)], [false, true])
  assert.deepEqual(hecho, [["recortar"], ["recortar"]])
})

test("el lanzador de un monitor que se va no deja suscripciones", { skip: sinAgs }, () => {
  sinRestos(() => Orion({}))
})
