// La bandeja: qué iconos salen, cuándo pasan al menú de desbordamiento, y que abrir y cerrar un menú
// retenga y suelte la barra, pida el contenido a la app y no deje señales al desmontar.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, creados, emitir, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { relojes, vencer } from "../../../servicios/energia/_falsos.ts"
import { desmontar, deTipo, emisor, espia, anotado } from "../../_dobles.ts"

const elemento = (id: string) => emisor({ id, menuModel: {}, gicon: null, status: 0, actionGroup: { id } as any,
  about_to_show: espia(`about_to_show ${id}`) })
const bandeja = emisor({ items: [] as any[] })
const [ocultas, ponerOcultas] = createState([] as string[])
const [umbral] = createState(3)
let retenciones = 0
let pedidosBandeja = 0
const visibilidad = { retenerPorMenu: () => { retenciones++; return () => { retenciones-- } } }
let autoCierre: any

let sistema: any, botonElemento: any, desbordamiento: any
if (!sinAgs) {
  const dobles = {
    "gi://AstalTray": { default: { get_default: () => bandeja, Status: { NEEDS_ATTENTION: 2 } } },
    "ags/estado/shell": {
      panelAutoClose: (cerrar: () => void) => (autoCierre = { cerrar, onEnter() {}, onLeave: () => cerrar(), cancel() {}, dispose() {} }),
    },
    "ags/modulos/ajustes/trayApps": { hiddenTrayApps: ocultas, trayOverflowAt: umbral },
    "ags/modulos/barra/componentes/anclaBarra": { colgarDeBarra() {} },
    "ags/modulos/barra/bandeja/limitesMenu": { limitarMenuBandeja: () => espia("sinLimites") },
    "ags/servicios/ventanas/acciones": { marcarPedidoDeEnfoqueBandeja: () => { pedidosBandeja++ } },
  }
  botonElemento = await cargarTsx("ags/modulos/barra/bandeja/BotonElementoBandeja.tsx", { dobles })
  desbordamiento = await cargarTsx("ags/modulos/barra/bandeja/DesbordamientoBandeja.tsx", {
    dobles: { ...dobles, "ags/modulos/barra/bandeja/BotonElementoBandeja": botonElemento },
  })
  sistema = await cargarTsx("ags/modulos/barra/bandeja/BandejaSistema.tsx", {
    dobles: {
      ...dobles,
      "ags/modulos/barra/bandeja/BotonElementoBandeja": botonElemento,
      "ags/modulos/barra/bandeja/DesbordamientoBandeja": desbordamiento,
    },
  })
}

const ids = (w: any) => arbol(w).filter((n) => n.tipo === "image").map((n) => n.props.gicon())

test("oculta los iconos elegidos en Ajustes y pasa a desbordamiento al llegar al umbral", { skip: sinAgs }, () => {
  bandeja.items = []
  const w = sistema.default({ visibilidad })
  const capsula = () => arbol(w).find((n) => n.clases.has("tray-capsula"))
  assert.equal(capsula().props.visible(), false, "bandeja vacía: sin cápsula")
  const falso = (id: string) => Object.assign(elemento(id), { gicon: id })
  bandeja.items = [falso("a"), falso("b")]
  bandeja.avisar("notify::items")
  assert.deepEqual(ids(w), ["a", "b"])
  bandeja.items = [...bandeja.items, falso("c")]
  bandeja.avisar("notify::items")
  const desb = () => arbol(w).find((n) => n.clases.has("tray-overflow"))
  assert.ok(desb(), "tres iconos: menú de desbordamiento")
  assert.deepEqual(ids(w), [], "y ninguno suelto en la barra")
  ponerOcultas(["b"])
  assert.equal(desb(), undefined)
  assert.deepEqual(ids(w), ["a", "c"])
  ponerOcultas([])
})

test("un icono: abrir su menú retiene la barra y pide el contenido; desmontar lo suelta todo", { skip: sinAgs }, () => {
  const e = elemento("app-x")
  const w = botonElemento.default({ elemento: e, visibilidad, alCambiarMenu: espia("menu") })
  const popover = widget("Gtk.Popover")
  const acciones: unknown[] = []
  popover.insert_action_group = (n: string) => { acciones.push(n) }
  // El `$` del JSX corre antes de que el test ponga el popover: se vuelve a avisar como haría GTK.
  w.props.popover = popover
  w.insert_action_group = () => {}
  assert.equal(w.props.sensitive(), true)
  anotado()
  w.active = true
  emitir(w, "notify::active")
  assert.equal(retenciones, 1)
  assert.deepEqual(anotado().map((a) => a[0]), ["sinLimites", "about_to_show app-x", "menu"],
    "al cambiar de popover se sueltan los límites del anterior")
  pedidosBandeja = 0
  const controladores = popover.llamadas.filter(([n]: [string]) => n === "add_controller").map(([, a]: any) => a[0])
  emitir(controladores.find((c: any) => c.tipo === "Gtk.GestureClick"), "pressed")
  assert.equal(pedidosBandeja, 1, "el clic informa el pedido al servicio de ventanas")
  emitir(popover, "closed")
  assert.equal(retenciones, 0)
  w.active = true
  emitir(w, "notify::active")
  e.actionGroup = { otro: true }
  e.avisar("notify::action-group")
  assert.ok(acciones.length >= 6, "las acciones se vuelven a colgar al cambiar de proveedor")
  desmontar()
  assert.equal(retenciones, 0)
  assert.equal(e.escuchas(), 0)
})

test("desbordamiento: se cierra con animación salvo que haya un submenú abierto", { skip: sinAgs }, () => {
  relojes.clear()
  const [lista] = createState([elemento("a"), elemento("b"), elemento("c"), elemento("d"), elemento("e")])
  const w = desbordamiento.default({ elementos: lista, visibilidad })
  const menu = creados.findLast((c) => c.tipo === "Gtk.Popover" && c.clases.has("tray-overflow-popover"))
  const rejilla = menu.props.child
  const filas = deTipo(rejilla, "For")[0].hijos
  assert.deepEqual(filas.map((f: any) => f.hijos.length), [4, 1])
  w.active = true
  emitir(w, "notify::active")
  assert.equal(retenciones, 1)
  menu.props.visible = true
  const clic = deTipo(w, "Gtk.GestureClick")[0]
  const estados: unknown[] = []
  clic.props.onPressed({ set_state: (e: unknown) => estados.push(e) })
  assert.ok(menu.clases.has("closing"))
  assert.equal(relojes.size, 1)
  vencer()
  assert.ok(menu.llamadas.some(([n]: [string]) => n === "popdown"))
  emitir(menu, "closed")
  assert.equal(retenciones, 0)

  // Con el menú de un icono abierto, salir con el puntero no cierra la rejilla.
  const icono = filas[0].hijos[0]
  const submenu = widget("Gtk.Popover")
  submenu.insert_action_group = () => {}
  icono.props.popover = submenu
  icono.insert_action_group = () => {}
  icono.active = true
  emitir(icono, "notify::active")
  menu.clases.delete("closing")
  relojes.clear()
  autoCierre.cerrar()
  assert.equal(relojes.size, 0, "no se programa el cierre")
  assert.equal(menu.clases.has("closing"), false)
  desmontar()
  assert.equal(retenciones, 0)
})
