// El desplegable que usan todos los ajustes y Quick Settings: abrir, elegir, filtrar, un solo abierto a
// la vez, cierre con clic fuera o al desplazar, y sin señales colgadas al desmontar.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, emitir, pulsar, textos, tiene, widget } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { relojes, vencer } from "../energia/_falsos.ts"
import { desmontar, emisor } from "../../modulos/_dobles.ts"

class Overlay { static toString() { return "Gtk.Overlay" } }
class ScrolledWindow { static toString() { return "Gtk.ScrolledWindow" } }
class Viewport { static toString() { return "Gtk.Viewport" } }

const m = sinAgs ? null : await cargarTsx("ags/servicios/pantalla/controls.tsx", {
  dobles: {
    "ags/gtk4": { Gtk: new Proxy({ Overlay, ScrolledWindow, Viewport } as any, {
      get: (t, p: string) => p in t ? t[p] : (globalThis as any).__universal(`Gtk.${p}`),
    }) },
  },
})

function montar(extra: object = {}) {
  const elegidos: string[] = []
  const [actual] = createState("Uno")
  const [opciones, ponerOpciones] = createState([
    { value: "1", label: "Uno", active: true }, { value: "2", label: "Dos" }, { value: "3", label: "Tres" },
  ])
  const raiz = m.DisplaySelect({ current: actual, options: opciones, onSelect: (v: string) => elegidos.push(v), ...extra })
  const gatillo = raiz.hijos[0]
  const host = Object.assign(Object.create(Overlay.prototype), {
    superpuesto: null as any, controladores: [] as any[],
    get_parent: () => null, has_css_class: (c: string) => c === "display-select-host",
    add_overlay(w: any) { this.superpuesto = w; w.padre = this }, remove_overlay(w: any) { this.superpuesto = null; w.padre = null },
    set_clip_overlay() {}, set_measure_overlay() {}, get_width: () => 400, get_height: () => 600,
    add_controller(c: any) { this.controladores.push(c) }, remove_controller(c: any) { this.controladores.splice(this.controladores.indexOf(c), 1) },
    pick: () => host.bajo, bajo: null as any,
  })
  const ajuste = emisor({})
  const rodillo = Object.assign(Object.create(ScrolledWindow.prototype), { get_parent: () => host, get_vadjustment: () => ajuste })
  gatillo.get_parent = () => rodillo
  gatillo.compute_point = () => [true, { x: 10, y: 20 }]
  // La lista se mide antes de colgarla: se le pone la medida en la primera apertura.
  const prepararLista = () => {
    const original = host.add_overlay.bind(host)
    host.add_overlay = (w: any) => { w.measure = () => [0, 100]; w.get_parent = () => w.padre; original(w) }
  }
  prepararLista()
  const lista = () => host.superpuesto
  const filas = () => arbol(lista()).filter((n) => n.tipo === "button")
  const clicFuera = (donde: any) => {
    host.bajo = donde
    host.controladores[0].senales.get("pressed")[0]({ set_state() {} }, 1, 0, 0)
    vencer()
  }
  return { raiz, gatillo, abrir: () => pulsar(gatillo), lista, filas, elegidos, host, ajuste, ponerOpciones, clicFuera }
}

test("abre con todas las opciones, marca la activa, y elegir avisa y cierra", { skip: sinAgs }, () => {
  const s = montar()
  assert.equal(s.lista(), null)
  s.abrir()
  assert.deepEqual(s.filas().map((f) => textos(f, false)[0]), ["Uno", "Dos", "Tres"])
  assert.ok(tiene(s.filas()[0], "active") && !tiene(s.filas()[1], "active"))
  pulsar(s.filas()[2])
  assert.deepEqual(s.elegidos, ["3"])
  assert.equal(s.lista(), null)
  assert.equal(s.host.controladores.length, 0)
  assert.equal(s.ajuste.escuchas(), 0)
  desmontar()
})

test("el gatillo alterna, el clic fuera cierra y dentro no, y desplazar la página también cierra", { skip: sinAgs }, () => {
  relojes.clear()
  const s = montar()
  s.abrir()
  s.abrir()
  assert.equal(s.lista(), null)
  s.abrir()
  s.clicFuera(s.lista())
  assert.ok(s.lista(), "clic dentro de la lista")
  s.clicFuera(s.gatillo)
  assert.ok(s.lista(), "clic en el propio gatillo lo gestiona el gatillo")
  s.clicFuera(widget("otro"))
  assert.equal(s.lista(), null)
  s.abrir()
  s.ajuste.avisar("value-changed")
  assert.equal(s.lista(), null)
  assert.equal(s.ajuste.escuchas(), 0)
  desmontar()
})

test("abrir un desplegable cierra el que hubiera, y desmontar cierra el suyo", { skip: sinAgs }, () => {
  const a = montar()
  const b = montar()
  a.abrir()
  b.abrir()
  assert.equal(a.lista(), null)
  assert.ok(b.lista())
  desmontar()
  assert.equal(b.lista(), null)
})

test("con buscador filtra sin distinguir mayúsculas y dice cuando no hay nada", { skip: sinAgs }, () => {
  const s = montar({ buscador: "Buscar" })
  s.abrir()
  const entrada = arbol(s.lista()).find((n) => n.tipo === "entry")!
  const escribir = (t: string) => { entrada.get_text = () => t; entrada.props.onChanged(entrada) }
  const vacio = () => arbol(s.lista()).find((n) => n.clases.has("sp-selector-vacio"))!.props.visible()
  escribir("  TR ")
  assert.deepEqual(s.filas().map((f) => textos(f, false)[0]), ["Tres"])
  assert.equal(vacio(), false)
  escribir("zzz")
  assert.equal(s.filas().length, 0)
  assert.equal(vacio(), true)
  s.abrir()
  s.abrir()
  assert.equal(s.filas().length, 3, "al reabrir se vacía la búsqueda")
  desmontar()
})

test("sin un anfitrión donde pintarse no hace nada", { skip: sinAgs }, () => {
  const s = montar()
  s.gatillo.get_parent = () => null
  s.abrir()
  assert.equal(s.lista(), null)
  desmontar()
})
