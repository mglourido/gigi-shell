// La cabecera de Orion: buscador, pestañas con su indicador, montaje de las secciones y las curvas.
import assert from "node:assert/strict"
import { mock, test } from "node:test"
import { createState, emitir, limpiezas, universal, widget } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { controladores, hondo, leido, todos } from "../../_orion.ts"
import { desmontar, sinRestos } from "../../../_dobles.ts"

const hecho: unknown[][] = []
const apunta = (nombre: string) => (...a: unknown[]) => { hecho.push([nombre, ...a]) }

const [orionVisible, ponerVisible] = createState(false)
const [activeSection, ponerSeccion] = createState("inicio")
const [searchQuery, ponerConsulta] = createState("")
const [fondoShell, ponerFondo] = createState("negro")
const [transparencia] = createState(false)
const [alturaFranja, ponerAltura] = createState(120)
const oyentesSeccion = new Set<(s: string) => void>()
let buscador: any = null

const Gtk = universal("Gtk")
// Como GTK: cambiar el texto de una entrada emite `changed`.
Gtk.Entry = function () {
  const entrada = widget("Gtk.Entry")
  let texto = ""
  Object.defineProperty(entrada, "text", {
    get: () => texto, set: (v: string) => { if (v !== texto) { texto = v; emitir(entrada, "changed") } },
  })
  return entrada
}

const state = {
  orionVisible, activeSection, searchQuery,
  setQuery: apunta("resolver"), setSearchQuery: (t: string) => { hecho.push(["filtrar", t]); ponerConsulta(t) },
  setSection: (s: string) => { hecho.push(["seccion", s]); ponerSeccion(s); for (const f of oyentesSeccion) f(s) },
  onSectionChange: (f: (s: string) => void) => { oyentesSeccion.add(f); return () => oyentesSeccion.delete(f) },
}

let barra: any, SectionIndex: any, NavSections: any, CentroComandos: any, CornerCurve: any
const secciones = ["inicio", "apps", "rice", "keybinds", "reactivo"]
if (!sinAgs) {
  barra = await cargarTsx("ags/modulos/orion/components/shell/SearchBar.tsx", {
    dobles: {
      "ags/gtk4": { Gtk },
      "ags/modulos/orion/state": state,
      "ags/modulos/orion/data/rutas": { registrarBuscador: (b: unknown) => { buscador = b } },
    },
  })
  ;({ default: SectionIndex } = await cargarTsx("ags/modulos/orion/components/shell/SectionIndex.tsx",
    { dobles: { "ags/modulos/orion/state": state } }))
  ;({ default: NavSections } = await cargarTsx("ags/modulos/orion/components/shell/NavSections.tsx", {
    dobles: {
      "ags/modulos/orion/state": state,
      "ags/modulos/orion/components/sections/index": {
        SECTION_COMPONENTS: Object.fromEntries(secciones.map((s) => [s, (nav: unknown) => widget(`seccion-${s}`, { nav })])),
      },
      "ags/modulos/orion/components/sections/HomeSection": { ALTURA_FRANJA_SISTEMA: 40, alturaFranjaInicio: alturaFranja },
    },
  }))
  ;({ default: CentroComandos } = await cargarTsx("ags/modulos/orion/components/shell/CentroComandos.tsx"))
  ;({ default: CornerCurve } = await cargarTsx("ags/modulos/orion/components/shell/CornerCurve.tsx", {
    dobles: {
      "ags/modulos/ajustes/preferences": { fondoShell },
      "ags/servicios/energia/powerState": { transparenciaSuspendida: transparencia },
    },
  }))
}

const montarBarra = () => hondo(barra.default()).find((n) => n.tipo === "Gtk.Entry")

test("teclear resuelve una vez, al asentarse; vaciar, en el acto", { skip: sinAgs }, () => {
  const entrada = montarBarra()
  mock.timers.enable({ apis: ["setTimeout"] })
  hecho.length = 0
  entrada.text = "fi"
  entrada.text = "fire"
  mock.timers.tick(79)
  assert.deepEqual(hecho, [])
  mock.timers.tick(1)
  assert.deepEqual(hecho, [["resolver", "fire"]])
  entrada.text = ""
  assert.deepEqual(hecho.at(-1), ["resolver", ""])
  // Al cerrar Orion se cancela lo pendiente.
  ponerVisible(true)
  entrada.text = "x"
  ponerVisible(false)
  mock.timers.tick(200)
  assert.equal(hecho.filter(([, t]) => t === "x").length, 0)
  mock.timers.reset()
})

test("al abrir muestra la consulta vigente sin volver a resolverla", { skip: sinAgs }, () => {
  const entrada = montarBarra()
  ponerConsulta("reanudada")
  hecho.length = 0
  ponerVisible(true)
  assert.equal(entrada.text, "reanudada")
  assert.deepEqual(hecho, [])
  ponerVisible(false)
  ponerConsulta("")
})

test("escribir desde fuera: añadir una tecla, filtrar sin resolver y entrar en una carpeta", { skip: sinAgs }, () => {
  const entrada = montarBarra()
  entrada.text = "ab"
  entrada.llamadas.length = 0
  barra.focusSearchAndType("c")
  assert.equal(entrada.text, "abc")
  // El foco no puede seleccionar: la tecla siguiente sustituiría lo recién escrito.
  const foco = entrada.llamadas.map(([n]: [string]) => n).filter((n: string) => n.startsWith("grab_focus"))
  assert.deepEqual(foco, ["grab_focus_without_selecting"])
  mock.timers.enable({ apis: ["setTimeout"] })
  hecho.length = 0
  barra.mostrarEnBusqueda("SUPER + T")
  mock.timers.tick(200)
  assert.deepEqual([entrada.text, hecho], ["SUPER + T", [["filtrar", "SUPER + T"]]])
  hecho.length = 0
  buscador.escribir("/tmp/")
  mock.timers.tick(200)
  assert.deepEqual([buscador.leer(), hecho], ["/tmp/", [["resolver", "/tmp/"]]])
  mock.timers.reset()
})

test("con dos monitores, se escribe en el buscador de la ventana activa", { skip: sinAgs }, () => {
  const primera = montarBarra(), segunda = montarBarra()
  const ventanaUno = { is_active: true }, ventanaDos = { is_active: false }
  primera.props.root = ventanaUno
  segunda.props.root = ventanaDos
  barra.focusSearchAndType("a")
  assert.deepEqual([primera.text, segunda.text], ["a", ""])
  buscador.escribir("/usr/")
  assert.deepEqual([primera.text, segunda.text, buscador.leer()], ["/usr/", "", "/usr/"])
  barra.mostrarEnBusqueda("atajo")
  assert.deepEqual([primera.text, segunda.text], ["atajo", ""])
  ventanaUno.is_active = false
  ventanaDos.is_active = true
  barra.focusSearchAndType("b")
  assert.deepEqual([primera.text, segunda.text], ["atajo", "b"])
})

test("cada pestaña lleva a su sección y el indicador queda debajo de la activa", { skip: sinAgs }, () => {
  ponerSeccion("inicio")
  const raiz = SectionIndex()
  const botones = todos(raiz, "section-index-btn")
  assert.deepEqual(botones.map((b) => leido(b)[0]), ["Inicio", "Aplicaciones", "Temas", "Atajos"])
  hecho.length = 0
  for (const b of botones) emitir(b, "clicked")
  assert.deepEqual(hecho.map(([, s]) => s), ["inicio", "apps", "rice", "keybinds"])

  // Geometría: cada botón mide 80x20 y están en fila.
  const fila = hondo(raiz).find((n) => n.clases.has("section-index-row"))
  botones.forEach((b, i) => {
    b.props.width = 80; b.props.height = 20
    b.compute_bounds = (f: unknown) => [f === fila, { origin: { x: i * 82, y: 0 }, size: { width: 80, height: 20 } }]
  })
  const ticks = new Map<number, (w: unknown, r: unknown) => boolean>()
  let id = 0
  raiz.add_tick_callback = (f: any) => { ticks.set(++id, f); return id }
  raiz.remove_tick_callback = (n: number) => { ticks.delete(n) }
  const capa = hondo(raiz).find((n) => n.senales.has("get-child-position"))
  const indicador = hondo(raiz).find((n) => n.clases.has("section-index-indicator"))
  const posicion = () => {
    const r = { x: -1, y: -1, width: -1, height: -1 }
    assert.equal(emitir(capa, "get-child-position", indicador, r)[0], true)
    return [r.x, r.width]
  }
  const activo = () => botones.filter((b) => b.clases.has("active")).map((b) => leido(b)[0])

  ponerSeccion("apps")
  raiz.props.mapped = true
  emitir(raiz, "map")
  assert.deepEqual([posicion(), activo()], [[82, 80], ["Aplicaciones"]])
  ponerSeccion("keybinds")
  assert.equal(ticks.size, 1, "el cambio se anima")
  const [[n, paso]] = [...ticks]
  paso(raiz, { get_frame_time: () => 0 })
  paso(raiz, { get_frame_time: () => 130_000 })
  const [x, ancho] = posicion()
  assert.ok(x > 82 && x < 246 && x + ancho <= 326, `a medio camino: ${x} ${ancho}`)
  assert.equal(paso(raiz, { get_frame_time: () => 300_000 }), false)
  ticks.delete(n)
  assert.deepEqual([posicion(), activo()], [[246, 80], ["Atajos"]])

  // Una sección sin pestaña (resultados de búsqueda) esconde el indicador.
  ponerSeccion("reactivo")
  assert.deepEqual([indicador.opacity, activo()], [0, []])
  ponerSeccion("inicio")
  desmontar()
  assert.equal(ticks.size, 0)
  ponerSeccion("rice")
  assert.equal(ticks.size, 0, "destruido ya no escucha")
})

test("ocultarse antes de tener medida deja de esperar fotogramas", { skip: sinAgs }, () => {
  ponerSeccion("inicio")
  const raiz = SectionIndex()
  const ticks = new Set<number>()
  let id = 0
  raiz.add_tick_callback = () => { ticks.add(++id); return id }
  raiz.remove_tick_callback = (n: number) => { ticks.delete(n) }
  for (const b of todos(raiz, "section-index-btn")) b.compute_bounds = () => [false, null]
  raiz.props.mapped = true
  emitir(raiz, "map")
  assert.equal(ticks.size, 1, "sin medida, espera al siguiente fotograma")
  emitir(raiz, "unmap")
  assert.equal(ticks.size, 0)
})

test("la rueda sobre las pestañas las desplaza", { skip: sinAgs }, () => {
  const raiz = SectionIndex()
  const scroll = hondo(raiz).find((n) => n.tipo === "Gtk.ScrolledWindow")
  let valor = 0
  scroll.props.hadjustment = { get_value: () => valor, set_value: (v: number) => { valor = v } }
  const [rueda] = controladores(scroll, "EventControllerScroll")
  emitir(rueda, "scroll", 0, 2)
  assert.equal(valor, 80)
})

test("las secciones se montan todas, se enseña solo la activa y el viewport se ajusta", { skip: sinAgs }, () => {
  ponerSeccion("inicio")
  limpiezas.length = 0
  const scroll = NavSections({ navegacion: "nav" })
  const montadas = scroll.hijos[0].hijos
  const visibles = () => montadas.filter((w: any) => w.visible).map((w: any) => w.tipo)
  assert.equal(montadas.length, 5)
  assert.ok(montadas.every((w: any) => w.props.nav === "nav"))
  assert.deepEqual([visibles(), scroll.height_request], [["seccion-inicio"], 458 - 40 - 120])
  let desplazado: number | null = null
  scroll.props.vadjustment = { set_value: (v: number) => { desplazado = v } }
  state.setSection("apps")
  assert.deepEqual([visibles(), scroll.height_request, desplazado], [["seccion-apps"], 458, 0])
  ponerAltura(200)
  assert.equal(scroll.height_request, 458)
  state.setSection("inicio")
  assert.equal(scroll.height_request, 458 - 40 - 200)
  for (const soltar of limpiezas.splice(0)) soltar()
  assert.equal(oyentesSeccion.size, 0)
  ponerAltura(100)
  assert.equal(scroll.height_request, 458 - 40 - 200)
})

test("el centro de comandos monta pestañas y buscador; las curvas siguen al tema", { skip: sinAgs }, () => {
  assert.deepEqual(hondo(CentroComandos()).filter((n) => ["SectionIndex", "SearchBar"].includes(n.tipo)).map((n) => n.tipo),
    ["SectionIndex", "SearchBar"])
  limpiezas.length = 0
  for (const izquierda of [true, false]) {
    const area = CornerCurve({ left: izquierda })
    assert.ok(area.clases.has(izquierda ? "izquierda" : "derecha"))
    area.props.color = { red: 1, green: 1, blue: 1, alpha: 1 }
    const draw = area.llamadas.find(([n]: [string]) => n === "set_draw_func")[1][0]
    const colores: number[][] = []
    const cr = new Proxy({}, { get: (_t, p) => (...a: number[]) => { if (p === "setSourceRGBA") colores.push(a) } })
    draw(area, cr, 24, 24)
    assert.deepEqual(colores[0], [8 / 255, 8 / 255, 12 / 255, 0.94])
    ponerFondo("grafito")
    assert.ok(area.llamadas.some(([n]: [string]) => n === "queue_draw"))
    colores.length = 0
    draw(area, cr, 24, 24)
    assert.deepEqual(colores[0].slice(0, 3), [24 / 255, 24 / 255, 32 / 255])
    ponerFondo("negro")
  }
  assert.equal(limpiezas.length, 4, "cada curva suelta sus dos suscripciones")
})

test("el buscador y las pestañas de un monitor que se va no dejan suscripciones", { skip: sinAgs }, () => {
  sinRestos(() => { barra.default(); SectionIndex() })
})

test("al irse un monitor, su buscador deja de recibir lo que se escribe desde fuera", { skip: sinAgs }, () => {
  desmontar()
  const queda = montarBarra()
  const antes = limpiezas.length
  const seVa = montarBarra()
  for (const limpiar of limpiezas.splice(antes)) limpiar()
  barra.mostrarEnBusqueda("firefox")
  assert.deepEqual([queda.text, seVa.text ?? ""], ["firefox", ""])
  desmontar()
})
