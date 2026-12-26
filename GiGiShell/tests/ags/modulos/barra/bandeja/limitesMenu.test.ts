// El menú de una app de la bandeja no puede ser más grande que la pantalla: cada página va dentro de
// un desplazable acotado, las etiquetas se recortan y al soltarlo no quedan señales ni idles.
import assert from "node:assert/strict"
import test from "node:test"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { relojes, vencer } from "../../../servicios/energia/_falsos.ts"
import { emisor } from "../../_dobles.ts"

class Widget {
  hijos: Widget[] = []
  padre: Widget | null = null
  clases = new Set<string>()
  ancho = 100
  alto = 100
  get_first_child() { return this.hijos[0] ?? null }
  get_next_sibling() { return this.padre ? this.padre.hijos[this.padre.hijos.indexOf(this) + 1] ?? null : null }
  has_css_class(c: string) { return this.clases.has(c) }
  measure(o: string) { return [0, o === "H" ? this.ancho : this.alto, -1, -1] }
  poner(h: Widget) { h.padre = this; this.hijos.push(h) }
}
class Label extends Widget {
  puesto: Record<string, unknown> = {}
  set_max_width_chars(n: number) { this.puesto.max = n }
  set_ellipsize(v: unknown) { this.puesto.elipsis = v }
  set_wrap(v: boolean) { this.puesto.wrap = v }
}
const paginas = emisor({
  lista: [] as { hijo: Widget; nombre: string }[],
  get_n_items() { return this.lista.length },
  get_item(i: number) { const p = this.lista[i]; return { get_child: () => p.hijo, get_name: () => p.nombre } },
})
class Stack extends Widget {
  get_pages() { return paginas }
  queue_resize() {}
  remove(h: Widget) { paginas.lista = paginas.lista.filter((p) => p.hijo !== h); this.hijos.splice(this.hijos.indexOf(h), 1) }
  add_named(h: Widget, nombre: string) { this.poner(h); paginas.lista.push({ hijo: h, nombre }) }
  add_child(h: Widget) { this.add_named(h, "") }
}
class ScrolledWindow extends Widget {
  props: any
  constructor(props: any) { super(); this.props = props; for (const c of props.cssClasses) this.clases.add(c) }
  set_child(h: Widget) { this.poner(h) }
}

const m = sinAgs ? null : await cargarTsx("ags/modulos/barra/bandeja/limitesMenu.ts", {
  dobles: {
    "ags/gtk4": { Gtk: { Label, Stack, ScrolledWindow, Orientation: { HORIZONTAL: "H", VERTICAL: "V" }, PolicyType: {} } },
    "gi://Pango": { default: { EllipsizeMode: { END: "fin" } } },
  },
})

test("cada página queda acotada a 260 × 480 y sus etiquetas recortadas, también las que llegan luego", { skip: sinAgs }, () => {
  const pila = new Stack()
  const pagina = new Widget()
  const etiqueta = new Label()
  pagina.ancho = 900
  pagina.alto = 2000
  pagina.poner(etiqueta)
  pila.add_named(pagina, "main")
  const popover = { get_child: () => pila } as any
  relojes.clear()
  const soltar = m.limitarMenuBandeja(popover)
  const envoltorio = paginas.lista[0].hijo as ScrolledWindow
  assert.deepEqual([envoltorio.props.widthRequest, envoltorio.props.heightRequest], [260, 480])
  assert.equal(paginas.lista[0].nombre, "main")
  assert.deepEqual(etiqueta.puesto, { max: 24, elipsis: "fin", wrap: false })
  vencer()
  assert.equal(paginas.lista.length, 1)
  assert.equal(paginas.lista[0].hijo, envoltorio, "no se envuelve dos veces")
  const submenu = new Widget()
  pila.add_named(submenu, "sub")
  paginas.avisar("items-changed")
  paginas.avisar("items-changed")
  assert.equal(relojes.size, 1, "un solo idle para varios cambios")
  vencer()
  assert.ok(paginas.lista.every((p) => p.hijo.has_css_class("tray-menu-scroll")))
  paginas.avisar("items-changed")
  soltar()
  soltar()
  assert.deepEqual([relojes.size, paginas.escuchas()], [0, 0])
})

test("un popover sin pila de páginas se deja como está", { skip: sinAgs }, () => {
  const soltar = m.limitarMenuBandeja({ get_child: () => new Widget() } as any)
  soltar()
})
