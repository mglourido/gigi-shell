// Ventanas por monitor: se montan al conectarlo y, al irse, se desechan su ámbito y sus ventanas.
import assert from "node:assert/strict"
import test from "node:test"
import { cargarTsx, sinAgs } from "../../_tsx.ts"

const orden: string[] = []
let limpiezas: (() => void)[] = []
// Tipos de GObject de mentira: un gesto hereda de "Gesto", que hereda del raíz.
const desconectadas: string[] = []
const senalesDeTipo: Record<string, string[]> = { GtkGestureClick: ["pressed"], GtkGesture: ["begin"] }
const padres: Record<string, string> = { GtkGestureClick: "GtkGesture", GtkGesture: "GObject" }

const m = sinAgs ? null : await cargarTsx("ags/servicios/pantalla/porMonitor.ts", {
  dobles: {
    "gi://GObject": {
      default: {
        type_parent: (t: { name: string }) => ({ name: padres[t.name] }),
        signal_list_ids: (t: { name: string }) => senalesDeTipo[t.name] ?? [],
        signal_name: (id: string) => id,
        signal_handlers_disconnect_matched: (_c: unknown, { signalId }: { signalId: string }) => desconectadas.push(signalId),
      },
    },
    ags: {
      createRoot: (fn: (desechar: () => void) => unknown) => {
        const propias: (() => void)[] = []
        limpiezas = propias
        return fn(() => propias.forEach((limpiar) => limpiar()))
      },
    },
  },
})

const sacados: string[] = []
/** Un widget de mentira con la parte de la API de GTK que sirve para vaciarlo. */
function widget(tipo: string, api: string[] = [], ...hijos: any[]): any {
  const w: any = {
    tipo, padre: null, hijos,
    get_first_child: () => w.hijos[0] ?? null,
    get_next_sibling: () => w.padre?.hijos[w.padre.hijos.indexOf(w) + 1] ?? null,
  }
  const sacar = (h: any) => { sacados.push(`${tipo}>${h.tipo}`); w.hijos.splice(w.hijos.indexOf(h), 1); h.padre = null }
  const metodos: Record<string, any> = {
    remove: sacar,
    remove_all: () => [...w.hijos].forEach(sacar),
    remove_overlay: sacar,
    get_child: () => w.principal ?? w.hijos[0] ?? null,
    set_child: () => sacar(metodos.get_child()),
    set_start_widget: () => w.hijos[0] && sacar(w.hijos[0]),
    set_center_widget: () => {},
    set_end_widget: () => {},
    set_menu_model: () => {},
  }
  for (const nombre of api) w[nombre] = metodos[nombre]
  for (const h of hijos) h.padre = w
  return w
}
const ventanas: any[] = []
const crearVentana = (nombre: string) => {
  const ventana: any = widget("Window")
  ventana.destroy = () => { orden.push(`destruir ${nombre}`); ventanas.splice(ventanas.indexOf(ventana), 1) }
  ventanas.push(ventana)
}
// Cada nombre es siempre el mismo objeto, como un Gdk.Monitor mientras está conectado.
const creados = new Map<string, any>()
const monitor = (nombre: string, ancho = 1920) => creados.get(nombre) ?? creados.set(nombre, {
  nombre, ancho, get_geometry() { return { width: this.ancho } },
  connect(_senal: string, fn: () => void) { this.listo = fn; return 1 },
}).get(nombre)
let monitores = [monitor("A")]
const salidas = { monitores: () => monitores, ventanas: () => ventanas }
const montar = ({ nombre }: { nombre: string }) => {
  orden.push(`montar ${nombre}`)
  crearVentana(`${nombre}1`)
  crearVentana(`${nombre}2`)
  limpiezas.push(() => orden.push(`limpiar ${nombre}`))
}

test("monta los monitores nuevos y desmonta solo los que se van", { skip: sinAgs }, () => {
  crearVentana("ajena")
  const sincronizar = m.seguirMonitores(salidas, montar)
  assert.deepEqual(orden.splice(0), ["montar A"])

  sincronizar()
  assert.deepEqual(orden, [], "sin cambios no se vuelve a montar")

  monitores = [monitor("A"), monitor("B")]
  sincronizar()
  assert.deepEqual(orden.splice(0), ["montar B"])

  monitores = [monitor("B")]
  sincronizar()
  assert.deepEqual(orden.splice(0), ["limpiar A", "destruir A1", "destruir A2"])
  assert.equal(ventanas.length, 3, "quedan la ajena y las dos de B")

  monitores = []
  sincronizar()
  assert.deepEqual(orden.splice(0), ["limpiar B", "destruir B1", "destruir B2"])
  monitores = [monitor("A")]
  sincronizar()
  assert.deepEqual(orden.splice(0), ["montar A"])
})

test("un fallo al montar no deja ventanas sin dueño ni impide el resto", { skip: sinAgs }, (t) => {
  t.mock.method(console, "error", () => {})
  ventanas.length = 0
  orden.length = 0
  monitores = [monitor("X"), monitor("Y")]
  const sincronizar = m.seguirMonitores(salidas, ({ nombre }: { nombre: string }) => {
    crearVentana(nombre)
    if (nombre === "X") throw new Error("roto")
  })
  assert.equal(ventanas.length, 2)
  monitores = []
  sincronizar()
  assert.equal(ventanas.length, 0)
})

test("un monitor sin medidas todavía se monta cuando las tiene", { skip: sinAgs }, () => {
  orden.length = 0
  const nuevo = monitor("C", 0)
  monitores = [nuevo]
  const sincronizar = m.seguirMonitores(salidas, montar)
  sincronizar()
  assert.deepEqual(orden.splice(0), [])
  nuevo.ancho = 2560
  nuevo.listo()
  assert.deepEqual(orden.splice(0), ["montar C"])
})

test("al irse el monitor sus ventanas quedan vacías, no solo destruidas", { skip: sinAgs }, () => {
  // En GJS, un cierre de un hijo que mire a un antepasado lo retiene todo aunque la ventana se
  // destruya: solo sacar a cada hijo de su padre rompe el ciclo.
  ventanas.length = 0
  monitores = [monitor("C")]
  const unico = ["get_child", "set_child"]
  const sincronizar = m.seguirMonitores(salidas, () => {
    const lista = widget("Lista", ["remove", "remove_all"], widget("Fila", unico, widget("Texto")))
    const boton = widget("Boton", unico, widget("Etiqueta"))
    const encima = widget("Encima", [...unico, "remove_overlay"], widget("Fondo"), widget("Capa"))
    const centro = widget("Centro", ["set_start_widget", "set_center_widget", "set_end_widget"], widget("Inicio"))
    // Las tripas de un compuesto no tienen API pública: ni se tocan ni se recorren.
    const compuesto = widget("Deslizador", [], widget("Tripa", ["remove"], widget("Pieza")))
    const gesto = { constructor: { $gtype: { name: "GtkGestureClick" } } }
    // El menú de un MenuButton no es su hijo; el de un PopoverMenu lo monta GTK con su modelo.
    const menu = widget("Menu", unico, widget("Opciones"))
    const conMenu = widget("ConMenu", [...unico, "set_menu_model"])
    conMenu.get_popover = () => menu
    conMenu.set_popover = (p: unknown) => sacados.push(`popover ${p}`)
    const deModelo = widget("DeModelo", [...unico, "set_menu_model"], widget("Interno"))
    boton.observe_controllers = () => ({ get_n_items: () => 1, get_item: () => gesto })
    compuesto.set_draw_func = (fn: unknown) => sacados.push(`dibujo ${fn}`)
    const ventana = widget("Window", unico, widget("Caja", ["remove"], lista, boton, encima, centro, compuesto, conMenu, deModelo))
    ventana.destroy = () => sacados.push("destroy")
    ventanas.push(ventana)
  })
  sacados.length = 0
  monitores = []
  sincronizar()
  assert.deepEqual(sacados, [
    "destroy", "Window>Caja",
    "Caja>Lista", "Caja>Boton", "Caja>Encima", "Caja>Centro", "Caja>Deslizador",
    "Caja>ConMenu", "Caja>DeModelo",
    "Lista>Fila", "Boton>Etiqueta", "Encima>Capa", "Encima>Fondo", "Centro>Inicio",
    "dibujo null", "popover null", "Fila>Texto", "Menu>Opciones",
  ])
  assert.deepEqual(desconectadas, ["pressed", "begin"], "los cierres colgados de sus controladores")
})
