// Menús de la bandeja: en filas, y con ancho y alto acotados aunque la app mande textos enormes.
import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, relojes, simular, vencer } from "../../../servicios/energia/_falsos.ts"

class Widget { hijos: any[] = []; clases: string[] = []; natural = [900, 2000]
  get_first_child() { return this.hijos[0] ?? null }
  siguiente: any = null; get_next_sibling() { return this.siguiente }
  has_css_class(c: string) { return this.clases.includes(c) }
  measure(o: number) { return [0, this.natural[o]] } }
class Label extends Widget { max = 0; corte = ""; salto = true
  set_max_width_chars(n: number) { this.max = n } set_ellipsize(m: string) { this.corte = m } set_wrap(v: boolean) { this.salto = v } }
class Scrolled extends Widget { props: any; contenido: any
  constructor(p: any) { super(); this.props = p; this.clases = p.cssClasses } set_child(h: any) { this.contenido = h; this.hijos = [h] } }
let cambio: () => void = () => {}, desconectado = false
class Stack extends Widget { paginas: [string | null, any][] = []
  queue_resize() {} remove(h: any) { this.paginas = this.paginas.filter((p) => p[1] !== h) }
  add_named(h: any, n: string) { this.paginas.push([n, h]) } add_child(h: any) { this.paginas.push([null, h]) }
  get_pages() { return { connect: (_s: string, f: () => void) => ((cambio = f), 5), disconnect: () => { desconectado = true },
    get_n_items: () => this.paginas.length, get_item: (i: number) => ({ get_child: () => this.paginas[i][1], get_name: () => this.paginas[i][0] }) } } }
simular({
  "gi://GLib": { default: { ...GLib, idle_add: (p: number, f: () => unknown) => GLib.timeout_add(p, 0, f) } }, "gi://Pango": { default: { EllipsizeMode: { END: "fin" } } },
  "ags/gtk4": { Gtk: { Label, Stack, ScrolledWindow: Scrolled, Orientation: { HORIZONTAL: 0, VERTICAL: 1 }, PolicyType: {} } },
})
const base = "../../../../../ags/modulos/barra/bandeja"
const { agruparEnFilas } = await import(`${base}/rejilla.ts`)
const { limitarMenuBandeja } = await import(`${base}/limitesMenu.ts`)

test("filas del tamaño pedido, nunca de cero", () => {
  assert.deepEqual(agruparEnFilas([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]])
  assert.deepEqual(agruparEnFilas([1, 2], 0), [[1], [2]])
  assert.deepEqual(agruparEnFilas([], 3), [])
})

test("cada página se envuelve una vez en un desplazamiento acotado, también las nuevas", () => {
  const pila = new Stack(), pagina = new Widget(), pequena = new Widget(), texto = new Label()
  pagina.hijos = [texto]; pequena.natural = [100, 80]
  pila.paginas = [["raiz", pagina], [null, pequena]]
  pila.hijos = [pagina]
  const soltar = limitarMenuBandeja({ get_child: () => pila } as any)
  assert.deepEqual([texto.max, texto.corte, texto.salto], [24, "fin", false])
  const tamanos = () => pila.paginas.map(([n, h]) => [n, h.props.widthRequest, h.props.heightRequest])
  assert.deepEqual(tamanos(), [["raiz", 260, 480], [null, 100, 80]])
  vencer()
  pila.paginas.push(["sub", new Widget()])
  cambio(); cambio()
  assert.equal(relojes.size, 1)
  vencer()
  assert.equal(pila.paginas.length, 3)
  assert.ok(pila.paginas.every(([, h]) => h.clases.includes("tray-menu-scroll") && !h.contenido.clases.includes("tray-menu-scroll")))
  cambio()
  soltar(); soltar()
  assert.deepEqual([relojes.size, desconectado], [0, true])
})

test("un popover sin pila no se toca", () => {
  limitarMenuBandeja({ get_child: () => new Widget() } as any)()
})
