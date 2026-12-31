// Resultados de búsqueda, Atajos y Aplicaciones: qué hace cada fila, píldora y tecla, con el
// modelo de navegación por teclado real.
import assert from "node:assert/strict"
import { test } from "node:test"
import { createState, emitir, limpiezas, widget } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { gesto, gtkUtilsDoble, hallar, hondo, leido, todos } from "../../_orion.ts"
import { NavegacionBusqueda } from "../../../../../../ags/modulos/orion/components/shared/NavegacionBusqueda.ts"
import { sinRestos } from "../../../_dobles.ts"

const hecho: unknown[][] = []
const apunta = (nombre: string) => (...a: unknown[]) => { hecho.push([nombre, ...a]) }

const [searchResults, ponerResultados] = createState([] as any[])
const [searchQuery, ponerConsulta] = createState("")
const [orionVisible, ponerVisible] = createState(true)
const [activeSection, ponerSeccion] = createState("apps")
const [rightPanelVisible, ponerFicha] = createState(false)
const [keybinds, ponerAtajos] = createState([
  { name: "Ventanas", binds: [{ binding: "SUPER + Q", description: "Cerrar ventana" }, { binding: "SUPER + F", description: "Pantalla completa" }] },
  { name: "Apps", binds: [{ binding: "SUPER + T", description: "Terminal" }] },
])
let invalidar: (() => void) | null = null

const app = (id: string, nombre: string, exec: string, categorias = "") => ({
  get_id: () => id, get_name: () => nombre, get_commandline: () => exec, get_executable: () => exec.split(" ")[0],
  get_icon: () => null, get_categories: () => categorias, get_filename: () => `/falso/apps/${id}`,
})
let instaladas = [
  app("zed.desktop", "Zed", "zed %F", "Development;"),
  app("abeja.desktop", "Abeja", "abeja %u", "Game;"),
  app("navegador.desktop", "Navegador", "navegador", "Network;"),
]

const state = {
  searchResults, searchQuery, orionVisible, activeSection, rightPanelVisible,
  setSection: apunta("seccion"), hidePanel: apunta("cerrar"), showAppContext: apunta("ficha"),
  hideRightPanel: apunta("quitarFicha"), contextoDeCarpeta: (r: any) => ({ carpeta: r.meta.rutaCarpeta }),
}
const comunes = {
  "ags/modulos/orion/state": state,
  "ags/modulos/orion/components/shared/gtkUtils": gtkUtilsDoble,
  "ags/modulos/orion/components/shared/tarjetaApp": {
    crearIconoApp: () => widget("icono"),
    construirTileApp: (b: any, _i: unknown, nombre: string) => b.append(widget("nombre", { label: nombre })),
  },
}

let ReactiveSection: any, KeybindsSection: any, AppsSection: any
if (!sinAgs) {
  ;({ ReactiveSection } = await cargarTsx("ags/modulos/orion/components/sections/ReactiveSection.tsx", {
    dobles: { ...comunes, "ags/modulos/orion/data/historial": { registrarAtajo: apunta("atajo") } },
  }))
  ;({ KeybindsSection } = await cargarTsx("ags/modulos/orion/components/sections/KeybindsSection.tsx", {
    dobles: { ...comunes, "ags/servicios/escritorios/keybinds": { keybinds } },
  }))
  ;({ AppsSection } = await cargarTsx("ags/modulos/orion/components/sections/AppsSection.tsx", {
    dobles: {
      ...comunes,
      "ags/modulos/orion/data/launch": { launchApp: apunta("lanzar") },
      "ags/servicios/aplicaciones/catalogoInstaladas": { getAppInfos: () => instaladas },
      "ags/servicios/aplicaciones/invalidacionCatalogo": { registrarInvalidadorCatalogo: (f: () => void) => {
        invalidar = f; return () => { invalidar = null } } },
    },
  }))
}

const limpiar = () => { hecho.length = 0 }
/** `Gtk.Box.reorder_child_after`, que el doble solo anota. */
function conReorden<T extends Record<string, any>>(caja: T): T {
  ;(caja as any).reorder_child_after = (hijo: any, tras: any) => {
    caja.remove(hijo)
    if (tras) caja.insert_child_after(hijo, tras)
    else caja.prepend(hijo)
  }
  return caja
}

test("resultados: app (clic = ficha, doble clic = lanzar), acción, atajo y carpeta", { skip: sinAgs }, () => {
  const navegacion = new NavegacionBusqueda()
  const raiz = conReorden(ReactiveSection(navegacion))
  assert.ok(leido(raiz).includes("Sin resultados"))
  const resultados = [
    { id: "a", title: "Editor", action: apunta("abrirEditor"), meta: { exec: "editor", appId: "a.desktop" } },
    { id: "c", title: "Calculo", subtitle: "= 4", action: apunta("copiar") },
    { id: "k", title: "Terminal", navigateTo: "keybinds", action: apunta("nada"), meta: { kbBinding: "SUPER + T" } },
    { id: "d", title: "docs", subtitle: "~/docs", action: apunta("entrar"), mantieneAbierto: true, meta: { rutaCarpeta: "/falso/docs" } },
  ]
  ponerResultados(resultados)
  const fila = (t: string) => hallar(raiz, "rx-item", t)
  assert.equal(todos(raiz, "rx-item").length, 4)

  limpiar()
  emitir(fila("Editor"), "clicked")
  assert.equal(hecho[0][0], "ficha")
  assert.equal((hecho[0][1] as any).appId, "a.desktop")
  ;(hecho[0][1] as any).launch()
  assert.equal(hecho.at(-1)![0], "abrirEditor")
  limpiar()
  gesto(fila("Editor"), "GestureClick", "pressed", 2)
  emitir(fila("Editor"), "clicked")
  assert.deepEqual(hecho.map(([n]) => n), ["abrirEditor", "cerrar"])
  limpiar()
  emitir(fila("Calculo"), "clicked")
  // Una fila que no es app quita además la ficha de la anterior.
  assert.deepEqual(hecho.map(([n]) => n), ["quitarFicha", "copiar", "cerrar"])
  limpiar()
  emitir(fila("Terminal"), "clicked")
  assert.deepEqual(hecho.slice(1), [["atajo", "SUPER + T", "Terminal"], ["seccion", "keybinds"]])
  limpiar()
  emitir(fila("docs"), "clicked")
  // Seleccionar la previsualiza y el clic la vuelve a pedir: siempre la ficha, nunca abrirla.
  assert.ok(hecho.length > 0 && hecho.every(([n, f]) => n === "ficha" && (f as any).carpeta === "/falso/docs"))
  limpiar()
  gesto(fila("docs"), "GestureClick", "pressed", 2)
  assert.deepEqual(hecho, [["entrar"]], "entrar en una carpeta no cierra Orion")

  // Teclado: flechas, previsualizar y Enter sobre la misma fila.
  limpiar()
  // Desde «docs», la última: dos arriba.
  navegacion.moverVertical(-1)
  navegacion.moverVertical(-1)
  assert.ok(fila("Calculo").clases.has("seleccionado"))
  assert.equal(todos(raiz, "seleccionado").length, 1)
  limpiar()
  navegacion.activarSeleccionado()
  assert.deepEqual(hecho.map(([n]) => n), ["copiar", "cerrar"])
})

test("resultados: las filas que siguen se reutilizan y se reordenan; un aviso sustituye a la lista", { skip: sinAgs }, () => {
  ponerResultados([])
  const raiz = conReorden(ReactiveSection(new NavegacionBusqueda()))
  const r = (id: string) => ({ id, title: id, action: () => {} })
  ponerResultados([r("uno"), r("dos")])
  const [uno, dos] = todos(raiz, "rx-result-row")
  ponerResultados([r("dos"), r("tres"), r("uno")])
  const filas = todos(raiz, "rx-result-row")
  assert.deepEqual(filas.map((f) => leido(f)[0]), ["dos", "tres", "uno"])
  assert.ok(filas[0] === dos && filas[2] === uno, "no se recrean")
  const [primero, , ultimo] = todos(raiz, "rx-item")
  ultimo.has_focus = true
  emitir(ultimo, "notify::has-focus")
  assert.deepEqual([ultimo.clases.has("seleccionado"), primero.clases.has("seleccionado")], [true, false])
  ponerResultados([{ id: "x", title: "No se pudo leer", soloTexto: true }])
  const vacia = hallar(raiz, "rx-empty")
  assert.deepEqual([todos(raiz, "rx-result-row").length, vacia.label, vacia.visible], [0, "No se pudo leer", true])
})

test("atajos: filtra por tecla o descripción y avisa si no queda nada", { skip: sinAgs }, () => {
  ponerConsulta("")
  const raiz = KeybindsSection()
  const visibles = () => todos(raiz, "kb-group").filter((g) => g.visible)
    .flatMap((g) => todos(g, "kb-row").filter((f) => f.visible).map((f) => leido(f)[1]))
  const vacio = () => hallar(raiz, "kb-empty").visible
  assert.equal(visibles().length, 3)
  ponerConsulta("  TERMI ")
  assert.deepEqual([visibles(), vacio()], [["Terminal"], false])
  ponerConsulta("super + f")
  assert.deepEqual(visibles(), ["Pantalla completa"])
  ponerConsulta("zzz")
  assert.deepEqual([visibles(), vacio()], [[], true])

  // Cerrado solo se apunta; al abrir se rehace con la config nueva y el filtro vigente.
  ponerConsulta("")
  ponerVisible(false)
  ponerAtajos([{ name: "Nuevo", binds: [{ binding: "SUPER + N", description: "Nueva" }] }])
  ponerConsulta("termi")
  assert.equal(visibles().length, 3)
  ponerConsulta("")
  ponerVisible(true)
  assert.deepEqual(visibles(), ["Nueva"])
})

function montarApps(navegacion = new NavegacionBusqueda()) {
  const raiz = AppsSection(navegacion)
  const rejilla = hondo(raiz).find((n) => n.tipo === "Gtk.FlowBox")
  const abrir = () => { raiz.props.mapped = true; emitir(raiz, "map") }
  const nombres = () => {
    const modo = rejilla.visible ? todos(raiz, "apps-tile") : todos(raiz, "apps-row")
    return modo.map((b) => leido(b)[0])
  }
  const boton = (n: string) => todos(raiz, rejilla.visible ? "apps-tile" : "apps-row").find((b) => leido(b)[0] === n)
  return { raiz, navegacion, abrir, nombres, boton, rejilla }
}

test("aplicaciones: categorías, mosaico o lista, clic = ficha y doble clic = lanzar", { skip: sinAgs }, () => {
  const a = montarApps()
  assert.deepEqual(a.nombres(), [], "no se lee el catálogo hasta mostrar la sección")
  a.abrir()
  assert.deepEqual(a.nombres(), ["Abeja", "Navegador", "Zed"])
  assert.ok(leido(a.raiz).includes("3 aplicaciones"))

  limpiar()
  emitir(a.boton("Abeja"), "clicked")
  const ficha = hecho[0][1] as any
  assert.deepEqual([ficha.appId, ficha.execRaw, ficha.desktopFile], ["abeja.desktop", "abeja", "/falso/apps/abeja.desktop"])
  ficha.launch()
  assert.deepEqual(hecho.at(-1), ["lanzar", "abeja", { id: "abeja.desktop", nombre: "Abeja", icono: "application-x-executable" }])
  limpiar()
  gesto(a.boton("Zed"), "GestureClick", "pressed", 2)
  emitir(a.boton("Zed"), "clicked")
  assert.deepEqual(hecho.map(([n, x]) => [n, x]), [["lanzar", "zed"], ["cerrar", undefined]])

  emitir(hallar(a.raiz, "apps-mode-toggle"), "clicked")
  assert.ok(leido(a.raiz).includes("Lista"))
  assert.deepEqual(a.nombres(), ["Abeja", "Navegador", "Zed"])
  emitir(hallar(a.raiz, "apps-cat-btn", "Juegos"), "clicked")
  assert.deepEqual([a.nombres(), leido(a.raiz).includes("1 aplicación")], [["Abeja"], true])
  assert.ok(hallar(a.raiz, "apps-cat-btn", "Juegos").clases.has("active"))
  emitir(hallar(a.raiz, "apps-cat-btn", "Todas"), "clicked")
  assert.ok(a.rejilla.visible, "«Todas» vuelve al mosaico")
  for (const [categoria, nombres] of [["Internet", ["Navegador"]], ["Dev", ["Zed"]], ["Oficina", []],
    ["Multimedia", []], ["Sistema", []], ["Gráficos", []]] as const) {
    emitir(hallar(a.raiz, "apps-cat-btn", categoria), "clicked")
    assert.deepEqual(a.nombres(), [...nombres], categoria)
  }
})

test("aplicaciones: el teclado selecciona; la ficha abierta sigue a la selección", { skip: sinAgs }, () => {
  ponerSeccion("apps")
  const a = montarApps()
  a.abrir()
  limpiar()
  a.navegacion.moverResultados(1)
  assert.ok(a.boton("Abeja").clases.has("seleccionado"))
  assert.deepEqual(hecho, [], "sin ficha abierta, moverse no la abre")
  ponerFicha(true)
  a.navegacion.moverEnCuadricula("derecha")
  assert.equal((hecho.at(-1)![1] as any).name, "Navegador")
  limpiar()
  a.navegacion.activarSeleccionado()
  assert.equal(hecho[0][0], "ficha")
  ponerFicha(false)

  // El foco de GTK (ratón, lector de pantalla) entra por la misma selección.
  const zed = a.boton("Zed")
  zed.has_focus = true
  emitir(zed, "notify::has-focus")
  assert.deepEqual([zed.clases.has("seleccionado"), a.boton("Navegador").clases.has("seleccionado")], [true, false])
})

test("aplicaciones: instalar o quitar repinta al verse; al destruirse no queda escuchando", { skip: sinAgs }, () => {
  limpiezas.length = 0
  const a = montarApps()
  a.abrir()
  emitir(hallar(a.raiz, "apps-cat-btn", "Juegos"), "clicked")
  a.raiz.props.mapped = false
  instaladas = [...instaladas, app("yoyo.desktop", "Yoyo", "yoyo", "Game;")]
  invalidar!()
  assert.deepEqual(a.nombres(), ["Abeja"])
  a.raiz.props.mapped = true
  emitir(a.raiz, "map")
  assert.deepEqual(a.nombres(), ["Abeja", "Yoyo"])
  instaladas = instaladas.slice(1)
  invalidar!()
  assert.deepEqual(a.nombres(), ["Abeja", "Yoyo"])
  for (const soltar of limpiezas.splice(0)) soltar()
  assert.equal(invalidar, null)
})

test("resultados y atajos de un monitor que se va no dejan suscripciones", { skip: sinAgs }, () => {
  sinRestos(() => { ReactiveSection(new NavegacionBusqueda()); KeybindsSection() })
})
