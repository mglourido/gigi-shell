// La vista de escritorios montada: qué enseña al abrirse, qué hace cada clic, Escape y la rueda, y
// que al cerrarse suelta la captura y las vistas en vivo.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, porClase, textos, universal, widget } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { turno } from "../../servicios/energia/_falsos.ts"
import { anotado, desmontar, espia, sinRestos } from "../_dobles.ts"
import { estado } from "../ajustes/_comunes.ts"

const visible = estado(false)
const fijada = estado(true)
const gestos: any[] = []
const ajuste = { valor: 0, get_upper: () => 1000, get_page_size: () => 400, get_value: () => ajuste.valor, set_value: (v: number) => { ajuste.valor = v } }
const enMonitor = (id: number, name = "PANT-1") => ({ id, name: `${id}`, get_monitor: () => ({ name }) })
let escritorios = [enMonitor(2), enMonitor(1), enMonitor(7, "OTRA-2"), enMonitor(-98)]
let enfocado = "PANT-1"
let refrescar = () => {}

const clase = (tipo: string, extra: object = {}) => function (props?: any) {
  const w = Object.assign(widget(`Gtk.${tipo}`, props), extra)
  if (tipo === "Overlay") w.add_overlay = (c: any) => w.append(c)
  if (tipo.startsWith("Gesture") || tipo.startsWith("EventController")) gestos.push(w)
  return w
}
const fabricas: Record<string, unknown> = Object.fromEntries(["Box", "Label", "Image", "Overlay", "Picture",
  "GestureClick", "EventControllerKey", "EventControllerScroll"].map((t) => [t, clase(t)]))
fabricas.ScrolledWindow = clase("ScrolledWindow", { get_vadjustment: () => ajuste })
fabricas.Scrollbar = class {}

let m: any
if (!sinAgs) {
  m = await cargarTsx("ags/modulos/vista-escritorios/VistaEscritorios.tsx", {
    dobles: {
      "ags/gtk4": {
        Gtk: new Proxy(universal("Gtk"), { get: (t, p) => (p as string) in fabricas ? fabricas[p as string] : Reflect.get(t, p) }),
        Astal: new Proxy(universal("Astal"), { get: (t, p) => p === "Window" ? clase("Window") : Reflect.get(t, p) }),
      },
      "gi://Gdk": { default: { KEY_Escape: 27, BUTTON_PRIMARY: 1, BUTTON_SECONDARY: 3 } },
      "ags/gtk4/app": { default: {} },
      "ags/process": { execAsync: async (argv: string[]) => { espia("lua")(argv[2]) } },
      system: { default: { gc() {} } },
      "ags/modulos/barra/escritorios/areaUtilSalida": { mismaArea: () => true, obtenerAreaUtilSalida: async () => null },
      "ags/modulos/barra/escritorios/fondoMiniatura": { cargarFondoMiniatura: () => () => {} },
      "ags/modulos/barra/escritorios/iconos": { obtenerIconosClientesEscritorio: (cs: any[]) => cs.map((c) => ({ esGlifo: true, icono: c.class })) },
      "ags/servicios/energia/powerState": { wsPreviewSuspended: estado(false) },
      "ags/servicios/escritorios/controlador": {
        obtenerHyprland: () => ({
          get_focused_monitor: () => ({ name: enfocado, refresh_rate: 60 }),
          get_workspaces: () => escritorios,
          get_clients: () => [{ address: "0x1", class: "editor", workspace: { id: 2 } }],
        }),
        suscribirDatosEscritorios: (fn: () => void) => { refrescar = fn; fn(); return () => {} },
      },
      "ags/servicios/escritorios/operaciones": { enfocarEscritorio: async (id: number) => { espia("ir")(id) } },
      "ags/servicios/ventanas/emergentesX11": { filtrarVentanasDeUsuario: (x: unknown) => x },
      "ags/utilidades/blurSuave": { blurSuave: async () => {} },
      "ags/modulos/vista-escritorios/capturaEscritorios": {
        iniciarCapturaEscritorios: (o: any) => ({
          anadir: (id: number) => espia("captura")(id, !!o.soloRefinado),
          quitar: (id: number) => espia("quitar")(id),
          detener: () => espia("detener")(!!o.soloRefinado),
        }),
      },
      "ags/modulos/vista-escritorios/estado": {
        cerrarVistaEscritorios: () => { espia("cerrar")(); visible.poner(false) },
        vistaEscritoriosFijada: () => fijada(), vistaEscritoriosVisible: visible,
      },
    },
  })
}

const asentar = async () => { for (let i = 0; i < 8; i++) await turno() }
const hecho = (nombre: string) => anotado().filter((a) => a[0] === nombre).map((a) => a.slice(1))
const pulsarEn = (w: any, boton: number) => {
  const gesto = w.llamadas.find((l: any) => l[0] === "add_controller")[1][0]
  gesto.get_current_button = () => boton
  gesto.set_state = () => {}
  gesto.senales.get("pressed")[0]()
}

let ventana: any
const miniaturas = () => porClase(ventana, "ve-miniatura")
const controlador = (tipo: string) => gestos.find((g) => g.tipo === tipo)

test("solo se abre en el monitor enfocado, con sus escritorios normales en orden", { skip: sinAgs }, async () => {
  ventana = m.default({ get_connector: () => "PANT-1", get_geometry: () => ({ width: 1920, height: 1080 }), get_scale: () => 1 })
  enfocado = "OTRA-2"
  visible.poner(true)
  await asentar()
  assert.equal(miniaturas().length, 0)
  visible.poner(false)
  enfocado = "PANT-1"
  anotado()
  visible.poner(true)
  await asentar()
  assert.equal(ventana.get_visible(), true)
  assert.deepEqual(miniaturas().map((w) => textos(w).find((t) => t.startsWith("Escritorio"))), ["Escritorio 1", "Escritorio 2"])
  assert.ok(textos(miniaturas()[1]).includes("editor"), "los iconos de sus ventanas")
  assert.deepEqual(hecho("captura"), [[1, false], [2, false]])
})

test("clic derecho amplía y vuelve a plegar; clic izquierdo va al escritorio y cierra", { skip: sinAgs }, async () => {
  anotado()
  pulsarEn(miniaturas()[0], 3)
  assert.equal(porClase(ventana, "ve-grande").length, 1)
  assert.ok(miniaturas()[0].clases.has("ve-seleccionada"))
  pulsarEn(miniaturas()[0], 3)
  assert.equal(porClase(ventana, "ve-grande").length, 0)
  pulsarEn(miniaturas()[0], 3)
  pulsarEn(porClase(ventana, "ve-grande")[0], 3)
  assert.equal(porClase(ventana, "ve-grande").length, 0)
  anotado()
  pulsarEn(miniaturas()[1], 1)
  await asentar()
  assert.equal(ventana.get_visible(), false)
  const eventos = anotado()
  assert.deepEqual(eventos.filter((a) => a[0] === "ir"), [["ir", 2]])
  assert.ok(eventos.some((a) => a[0] === "detener" && a[1] === false), "suelta la captura")
  const lua = eventos.filter((a) => a[0] === "lua").map((a) => a[1]).join(";")
  assert.match(lua, /vista_en_vivo\(1, false\)/)
  assert.match(lua, /vista_en_vivo\(2, false\)/)
})

test("Escape cierra; el clic en el fondo solo si está fijada", { skip: sinAgs }, async () => {
  visible.poner(true)
  await asentar()
  anotado()
  const tecla = controlador("Gtk.EventControllerKey").senales.get("key-pressed")[0]
  assert.equal(tecla(null, 65), false)
  assert.deepEqual(hecho("cerrar"), [])
  assert.equal(tecla(null, 27), true)
  assert.deepEqual(hecho("cerrar"), [[]])

  visible.poner(true)
  await asentar()
  anotado()
  const raiz = porClase(ventana, "ve-fondo")[0]
  const gestoFondo = raiz.llamadas.filter((l: any) => l[0] === "add_controller").at(-1)![1][0]
  let bajoElPuntero: any = raiz
  raiz.pick = () => bajoElPuntero
  const emitirFondo = () => gestoFondo.senales.get("pressed")[0](null, 1, 0, 0)
  fijada.poner(false)
  emitirFondo()
  fijada.poner(true)
  bajoElPuntero = miniaturas()[0]
  emitirFondo()
  assert.deepEqual(hecho("cerrar"), [])
  bajoElPuntero = raiz
  emitirFondo()
  assert.deepEqual(hecho("cerrar"), [[]])
})

test("la rueda avanza de fila en fila sin salirse; al desaparecer un escritorio se quita", { skip: sinAgs }, async () => {
  visible.poner(true)
  await asentar()
  const cuadricula = arbol(ventana).find((w) => w.tipo === "Gtk.ScrolledWindow").hijos[0]
  cuadricula.hijos[0].get_height = () => 268
  const rueda = controlador("Gtk.EventControllerScroll").senales.get("scroll")[0]
  ajuste.valor = 0
  assert.equal(rueda(null, 0, 1), true)
  assert.equal(ajuste.valor, 300)
  rueda(null, 0, 1)
  rueda(null, 0, 1)
  assert.equal(ajuste.valor, 600, "tope")
  anotado()
  escritorios = [enMonitor(1)]
  refrescar()
  await asentar()
  assert.equal(miniaturas().length, 1)
  assert.deepEqual(hecho("quitar"), [[2]])
  visible.poner(false)
  desmontar()
})

test("un monitor que se va se lleva su vista sin dejar suscripciones", { skip: sinAgs }, () => {
  visible.poner(false)
  sinRestos(() => m.default({ get_connector: () => "PANT-1", get_geometry: () => ({ width: 1920, height: 1080 }), get_scale: () => 1 }))
})
