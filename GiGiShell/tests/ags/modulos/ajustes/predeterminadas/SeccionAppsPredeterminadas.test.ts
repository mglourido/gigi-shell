// Ajustes > Apps predeterminadas: elegir en el desplegable, gestionar las candidatas (añadir, quitar),
// el buscador de tipos y la terminal. El servicio es un doble: no se toca mimeapps.list.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, tiene, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, desmontar, deTipo, emisor, espia } from "../../_dobles.ts"
import { cargarComunes, entrada, junto } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/predeterminadas.json" with { type: "json" }

const IDS = ["navegador", "correo", "archivos", "pdf", "imagenes", "video", "musica", "texto", "comprimidos",
  "codigo", "markdown", "documentos", "hojas", "presentaciones"]
const candidatas: Record<string, { id: string; nombre: string; icono: string }[]> = {}
const actuales: Record<string, string> = {}
for (const id of [...IDS, "terminal"]) {
  candidatas[id] = [{ id: `${id}-a`, nombre: "A", icono: "" }, { id: `${id}-b`, nombre: "B", icono: "" }]
  actuales[id] = `${id}-a`
}
let puede = true
const deId = (id: string) => candidatas[id].find((c) => c.id === actuales[id]) ?? null
const fijar = (id: string, a: string) => { espia("fijar")(id, a); if (puede) actuales[id] = a; return puede }

class Overlay { static toString() { return "Gtk.Overlay" } }
class ScrolledWindow { static toString() { return "Gtk.ScrolledWindow" } }
class Viewport { static toString() { return "Gtk.Viewport" } }

let m: any
if (!sinAgs) {
  const comunes = await cargarComunes({
    "ags/gtk4": { Gtk: new Proxy({ Overlay, ScrolledWindow, Viewport } as any, {
      get: (o, p: string) => p in o ? o[p] : (globalThis as any).__universal(`Gtk.${p}`),
    }) },
    "ags/servicios/aplicaciones/appsPredeterminadas": {
      CATEGORIAS: IDS.map((id) => ({ id, icono: "i" })),
      buscarTiposArchivo: (q: string) => q.startsWith("pd") ? [{ mime: "application/pdf", descripcion: "documento", extensiones: ["pdf"] }] : [],
      categoriaDeTipo: () => ({ id: "pdf", icono: "i" }),
      candidatasCategoria: (c: any) => [...candidatas[c.id]], actualCategoria: (c: any) => deId(c.id),
      candidatasTerminal: () => [...candidatas.terminal], actualTerminal: () => deId("terminal"),
      fijarCategoria: (c: any, a: string) => fijar(c.id, a), fijarTerminal: (a: string) => fijar("terminal", a),
      anadirACategoria: (c: any, a: string) => {
        espia("anadir")(c.id, a)
        candidatas[c.id].push({ id: a, nombre: "Nueva", icono: "" })
        return true
      },
      quitarDeCategoria: (c: any, a: string) => {
        espia("quitar")(c.id, a)
        candidatas[c.id] = candidatas[c.id].filter((x) => x.id !== a)
        return true
      },
    },
    "ags/modulos/ajustes/inicio/catalogoApps": {
      catalogoAppsInstaladas: () => [{ id: "nueva", nombre: "Nueva", comando: "n", icono: "" }], iconoDesdeCadena: () => null,
      filtrarAppsInstaladas: (c: any[], q: string) => c.filter((a) => a.nombre.toLowerCase().includes(q.toLowerCase())),
    },
  })
  m = await cargarTsx("ags/modulos/ajustes/predeterminadas/SeccionAppsPredeterminadas.tsx", { dobles: comunes })
}

const desplegable = (v: any, titulo: string) => junto(v, titulo, (n) => n.tipo === "DisplaySelect")

test("cada categoría fija su app; la actual no se reescribe y un fallo se dice", { skip: sinAgs }, () => {
  const v = m.default()
  anotado()
  for (const id of IDS) {
    const d = desplegable(v, (t.categorias as any)[id].titulo)
    d.props.onSelect(`${id}-a`)
    d.props.onSelect(`${id}-b`)
    assert.deepEqual(anotado(), [["fijar", id, `${id}-b`]], id)
    assert.equal(valor(d.props.current), "B")
  }
  const terminal = desplegable(v, t.categorias.terminal.titulo)
  assert.equal(textos(v).includes(t.fila.error), false)
  puede = false
  terminal.props.onSelect("terminal-b")
  assert.deepEqual(anotado(), [["fijar", "terminal", "terminal-b"]])
  assert.equal(valor(terminal.props.current), "A")
  assert.ok(textos(v).includes(t.fila.error))
  puede = true
  terminal.props.onSelect("terminal-b")
  assert.equal(textos(v).includes(t.fila.error), false)
  desmontar()
})

test("gestionar: abre el panel, añade, quita, elige y cierra sin dejar señales", { skip: sinAgs }, () => {
  actuales.navegador = "navegador-a"
  const v = m.default()
  anotado()
  const host = Object.assign(Object.create(Overlay.prototype), {
    panel: null as any, controladores: [] as any[], get_parent: () => null,
    has_css_class: (c: string) => c === "display-select-host",
    add_overlay(p: any) { this.panel = p; p.get_parent = () => this.panel === p ? this : null },
    remove_overlay() { this.panel = null }, set_clip_overlay() {}, set_measure_overlay() {},
    get_width: () => 600, get_height: () => 800,
    add_controller(c: any) { this.controladores.push(c) },
    remove_controller(c: any) { this.controladores.splice(this.controladores.indexOf(c), 1) },
  })
  const ajuste = emisor({})
  const rodillo = Object.assign(Object.create(ScrolledWindow.prototype), { get_parent: () => host, get_vadjustment: () => ajuste })
  const pulsado = { get_parent: () => rodillo, compute_point: () => [true, { x: 500, y: 40 }], get_width: () => 28, get_height: () => 28 }
  const gestionar = junto(v, t.categorias.navegador.titulo, (n) => tiene(n, "pred-gestionar"))
  const abrir = () => gestionar.props.onClicked(pulsado)
  abrir()
  const panel = host.panel
  assert.ok(panel, "panel abierto")
  const filas = () => porClase(host.panel ?? panel, "pred-fila")
  assert.equal(filas().length, 2)
  const quitar = porClase(filas()[0], "pred-quitar")[0]
  assert.equal(valor(quitar.props.sensitive), false, "la predeterminada no se puede quitar")
  pulsar(porClase(filas()[1], "pred-quitar")[0])
  assert.deepEqual(anotado(), [["quitar", "navegador", "navegador-b"]])
  assert.equal(filas().length, 1)

  const campo = entrada(panel, t.fila.anadirMarcador)
  campo.set_text("zzz")
  assert.ok(textos(panel).includes(t.fila.sinResultados))
  campo.set_text("nue")
  pulsar(porClase(panel, "pred-resultado")[0])
  assert.deepEqual(anotado(), [["anadir", "navegador", "nueva"]])
  assert.equal(campo.texto, "")
  assert.equal(porClase(panel, "pred-resultado").length, 0)
  pulsar(porClase(filas()[1], "pred-opcion")[0])
  assert.deepEqual(anotado(), [["fijar", "navegador", "nueva"]])
  assert.equal(host.panel, null, "al elegir se cierra")
  assert.equal(ajuste.escuchas(), 0)
  assert.equal(host.controladores.length, 0)

  abrir()
  ajuste.avisar("value-changed")
  assert.equal(host.panel, null, "al desplazar se cierra")
  abrir()
  desmontar()
  assert.equal(host.panel, null)
  assert.equal(ajuste.escuchas(), 0)
})

test("buscador de tipos: lista lo que encuentra y fija sobre su categoría", { skip: sinAgs }, () => {
  actuales.pdf = "pdf-a"
  const v = m.default()
  anotado()
  const e = entrada(v, t.todos.marcador)
  e.set_text("zz")
  assert.ok(textos(v).includes(t.todos.sinResultados))
  e.set_text("pd")
  assert.ok(textos(v).includes("Documento") && !textos(v).includes(t.todos.sinResultados))
  assert.ok(textos(v).some((x) => x.includes(".pdf") && x.includes("application/pdf")))
  desplegable(v, "Documento").props.onSelect("pdf-b")
  assert.deepEqual(anotado(), [["fijar", "pdf", "pdf-b"]])
  desmontar()
})
