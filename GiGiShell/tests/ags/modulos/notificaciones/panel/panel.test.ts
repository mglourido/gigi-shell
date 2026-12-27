// El panel de notificaciones: cada botón de la cabecera y del pie, el filtro por app, el plegado de
// grupos y la ventana (Escape, salir con el ratón, temporizadores al desmontar).
import assert from "node:assert/strict"
import test from "node:test"
import { createState, emitir, porClase, pulsar, textos, tiene, valor, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { relojes, vencer } from "../../../servicios/energia/_falsos.ts"
import { anotado, deTipo, desmontar, emisor, espia, sinRestos } from "../../_dobles.ts"
import { estado } from "../../ajustes/_comunes.ts"

const n = (id: number, appName: string, read = false) => ({ id, appName, read })
const notificaciones = estado([] as any[])
const visible = estado(true)
const filtro = estado("all")
const seleccion = estado(false)
const elegidas = estado(new Set<number>())
const agrupar = estado(false)
const notifd = emisor({ dontDisturb: false })

let cabecera: any, pie: any, plana: any, agrupada: any, grupo: any, panel: any
if (!sinAgs) {
  const dobles = {
    "gi://AstalNotifd": { default: { get_default: () => notifd } },
    "ags/gtk4": { Gdk: { KEY_Escape: 65307 }, Astal: { WindowAnchor: { TOP: 1, BOTTOM: 2, RIGHT: 4 }, Layer: {}, Exclusivity: {}, Keymode: { ON_DEMAND: 2, NONE: 0 } } },
    "ags/modulos/notificaciones/store": {
      notifications: notificaciones, notifPanelVisible: visible, activeAppFilter: filtro,
      setActiveAppFilter: (v: string) => { espia("filtro")(v); filtro.poner(v) },
      selectionMode: seleccion, setSelectionMode: (v: boolean) => { espia("modoSeleccion")(v); seleccion.poner(v) },
      selectedIds: elegidas, setSelectedIds: (s: Set<number>) => { espia("elegidas")([...s]); elegidas.poner(s) },
      groupByApp: agrupar, setGroupByApp: (v: boolean) => { espia("agrupar")(v); agrupar.poner(v) },
      clearAllNotifications: espia("borrarTodas"), markAllRead: espia("leidas"), clearSelected: espia("borrarElegidas"),
      getAppsWithNotifs: () => ["all", ...new Set(notificaciones().map((x) => x.appName))],
      closeNotifPanel: espia("cerrar"),
    },
    "ags/estado/shell": { openSettingsPanel: espia("ajustes") },
    "ags/modulos/ajustes/preferences": { barTopMargin: () => 0, clasesFondoShell: (c: string) => [c] },
    "ags/utilidades/inputRegion": { clipWindowInputToContent: () => () => {} },
    "ags/estado/relevoPaneles": { iniciarPreparacion: () => () => {}, trasPreparacion: (fn: () => void) => { fn(); return () => {} } },
    "ags/modulos/notificaciones/panel/item/ItemNotificacion": {
      default: (p: any) => widget("item", { label: `aviso ${p.notif.id}` }),
    },
  }
  const RUTA = "ags/modulos/notificaciones"
  const cargar = (r: string, extra = {}) => cargarTsx(`${RUTA}/${r}.tsx`, { dobles: { ...dobles, ...extra } })
  const Filtros = await cargar("settings/AppFilterBar")
  cabecera = await cargar("panel/CabeceraPanel", { [`${RUTA}/settings/AppFilterBar`]: Filtros })
  pie = await cargar("panel/PiePanel")
  plana = await cargar("panel/ListaPlana")
  grupo = await cargar("panel/GrupoAplicacion")
  agrupada = await cargar("panel/ListaAgrupada", { [`${RUTA}/panel/GrupoAplicacion`]: grupo })
  panel = await cargar("NotificationPanel")
}

const conIcono = (v: any, icono: string) => {
  const hallados = porClase(v, "np-icon-btn").filter((b) => textos(b, false).includes(icono))
  assert.equal(hallados.length, 1, icono)
  return hallados[0]
}

test("cabecera: leídas, no molestar, selección, agrupar y ajustes", { skip: sinAgs }, () => {
  notificaciones.poner([n(1, "Correo"), n(2, "Chat", true)])
  const v = cabecera.default()
  anotado()
  assert.deepEqual(porClase(v, "np-unread-count").map((c) => textos(c, false)[0]), ["1"])
  pulsar(porClase(v, "np-unread-badge-btn")[0])
  pulsar(conIcono(v, "󰄵"))
  pulsar(conIcono(v, "󰂚"))
  assert.equal(notifd.dontDisturb, true)
  notifd.avisar("notify::dont-disturb")
  pulsar(conIcono(v, "󰪑"))
  assert.equal(notifd.dontDisturb, false)
  notifd.avisar("notify::dont-disturb")
  pulsar(conIcono(v, "󰒆"))
  elegidas.poner(new Set([1]))
  pulsar(conIcono(v, "󰒆"))
  pulsar(conIcono(v, "󰉋"))
  pulsar(conIcono(v, "󰒓"))
  assert.deepEqual(anotado().map((a) => a.length > 1 && a[0] !== "leidas" ? a : [a[0]]), [
    ["leidas"], ["leidas"], ["modoSeleccion", true], ["modoSeleccion", false], ["elegidas", []],
    ["agrupar", true], ["ajustes", "notifications"],
  ])
  agrupar.poner(false)
  desmontar()
})

test("cabecera: borrar todas pide confirmar y la confirmación caduca", { skip: sinAgs }, () => {
  relojes.clear()
  notificaciones.poner([n(1, "Correo")])
  const v = cabecera.default()
  anotado()
  pulsar(conIcono(v, "󰮚"))
  assert.deepEqual(anotado(), [])
  vencer()
  pulsar(conIcono(v, "󰮚"))
  assert.deepEqual(anotado(), [], "caducada, vuelve a pedir confirmación")
  pulsar(conIcono(v, "󰃰"))
  assert.deepEqual(anotado(), [["borrarTodas"]])
  assert.equal(relojes.size, 0)
  desmontar()
})

test("filtro por app: las fichas filtran y se rehacen solo con el panel a la vista", { skip: sinAgs }, () => {
  notificaciones.poner([n(1, "Zoo"), n(2, "Alfa")])
  const v = cabecera.default()
  const fichas = () => porClase(v, "np-filter-chip").map((f) => textos(f, false)[0])
  assert.deepEqual(fichas().slice(1), ["Alfa", "Zoo"])
  anotado()
  pulsar(porClase(v, "np-filter-chip")[2])
  assert.deepEqual(anotado(), [["filtro", "Zoo"]])
  assert.ok(tiene(porClase(v, "np-filter-chip")[2], "active"))
  pulsar(porClase(v, "np-filter-chip")[0])
  assert.deepEqual(anotado(), [["filtro", "all"]])
  visible.poner(false)
  notificaciones.poner([n(3, "Nueva")])
  assert.deepEqual(fichas().slice(1), ["Alfa", "Zoo"])
  visible.poner(true)
  assert.deepEqual(fichas().slice(1), ["Nueva"])
  desmontar()
})

test("pie: solo con selección; borra las elegidas y sale del modo", { skip: sinAgs }, () => {
  elegidas.poner(new Set())
  const v = pie.default()
  assert.equal(valor(porClase(v, "np-footer")[0].props.visible), false)
  elegidas.poner(new Set([1, 2]))
  assert.equal(valor(porClase(v, "np-footer")[0].props.visible), true)
  assert.ok(textos(v, false).includes("2"))
  anotado()
  pulsar(porClase(v, "danger")[0])
  assert.deepEqual(anotado(), [["borrarElegidas"], ["modoSeleccion", false]])
})

test("listas: lo más nuevo primero, hasta el límite, y el filtro oculta lo demás", { skip: sinAgs }, () => {
  notificaciones.poner([n(1, "A"), n(2, "B"), n(3, "A")])
  const limite = estado(2)
  const conservar = (fn: () => void) => fn()
  const lisa = plana.default({ conservarScroll: conservar, limite })
  assert.deepEqual(textos(lisa), ["aviso 3", "aviso 2"])
  limite.poner(9)
  assert.deepEqual(textos(lisa), ["aviso 3", "aviso 2", "aviso 1"])
  filtro.poner("B")
  assert.deepEqual(textos(lisa), ["aviso 2"])
  const porApp = agrupada.default({ conservarScroll: conservar, limite })
  assert.deepEqual(textos(porApp).filter((x) => x.startsWith("aviso")), ["aviso 2"])
  filtro.poner("all")
  assert.deepEqual(textos(porApp).filter((x) => x.startsWith("aviso")), ["aviso 3", "aviso 1", "aviso 2"])
  notificaciones.poner([n(4, "B")])
  assert.deepEqual(textos(porApp).filter((x) => x.startsWith("aviso")), ["aviso 4"])
  assert.deepEqual(textos(lisa), ["aviso 4"])
  desmontar()
})

test("grupo: la cabecera pliega, desmonta las filas al terminar y las vuelve a montar", { skip: sinAgs }, () => {
  const lista = estado([n(1, "A"), n(2, "A")])
  const v = grupo.default({ appName: "A", notificaciones: lista })
  const [revelador] = deTipo(v, "Gtk.Revealer")
  const filas = () => textos(v, false).filter((x) => x.startsWith("aviso"))
  assert.ok(textos(v).includes("2"))
  assert.equal(filas().length, 2)
  pulsar(porClase(v, "np-group-header")[0])
  assert.equal(valor(revelador.props.revealChild), false)
  assert.equal(filas().length, 2, "durante la animación siguen montadas")
  revelador.props.onNotifyChildRevealed({ get_reveal_child: () => false, get_child_revealed: () => false })
  assert.equal(filas().length, 0)
  pulsar(porClase(v, "np-group-header")[0])
  assert.equal(valor(revelador.props.revealChild), true)
  assert.equal(filas().length, 2)
})

test("la ventana: Escape cierra, salir con el ratón cierra tras una gracia y no quedan temporizadores", { skip: sinAgs }, () => {
  relojes.clear()
  visible.poner(false)
  const v = panel.default({})
  assert.equal(valor(v.props.visible), false)
  visible.poner(true)
  assert.equal(valor(v.props.visible), true)
  vencer()
  vencer()
  anotado()
  const [tecla] = deTipo(v, "Gtk.EventControllerKey")
  assert.equal(tecla.props.onKeyPressed(tecla, 97), false)
  assert.equal(tecla.props.onKeyPressed(tecla, 65307), true)
  assert.deepEqual(anotado(), [["cerrar"]])
  const [raton] = deTipo(v, "Gtk.EventControllerMotion")
  raton.props.onEnter()
  assert.equal(valor(v.props.keymode), 2, "con el ratón encima acepta teclado")
  raton.props.onLeave()
  raton.props.onEnter()
  vencer()
  assert.deepEqual(anotado(), [], "volver a entrar anula el cierre")
  raton.props.onLeave()
  vencer()
  assert.deepEqual(anotado(), [["cerrar"]])
  visible.poner(false)
  assert.equal(valor(v.props.keymode), 0)
  vencer()
  assert.equal(valor(v.props.visible), false, "se oculta al acabar la salida")
  visible.poner(true)
  desmontar()
  assert.equal(relojes.size, 0)
})

test("el panel de un monitor que se va no deja suscripciones, señales ni temporizadores", { skip: sinAgs }, () => {
  visible.poner(false)
  sinRestos(() => { cabecera.default(); panel.default({}) }, [notifd])
})
