// La campana de la barra: clic abre el panel, clic derecho alterna No molestar, y el icono y la
// visibilidad siguen al almacén.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, pulsar, textos } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { anotado, desmontar, deTipo, emisor, espia } from "../../../_dobles.ts"

const notifd = emisor({ dontDisturb: false })
const [notifications, ponerNotifs] = createState([] as { read: boolean }[])
const [panel, ponerPanel] = createState(false)

const m = sinAgs ? null : await cargarTsx("ags/modulos/barra/indicadores/notificaciones/BotonNotificaciones.tsx", {
  dobles: {
    "gi://AstalNotifd": { default: { get_default: () => notifd } },
    "ags/modulos/notificaciones/store": { notifications, notifPanelVisible: panel },
    "ags/estado/shell": { alternarPanelNotificaciones: espia("alternarPanel") },
    "ags/modulos/barra/componentes/indicadorCapsula": { registrarIndicadorCapsula() {} },
    "ags/modulos/barra/componentes/tituloBarra": { tituloBarra: (w: any, f: unknown) => { w.titulo = f } },
  },
})

test("clic abre el panel, clic derecho alterna No molestar y el icono lo refleja", { skip: sinAgs }, () => {
  const w = m.default()
  assert.equal(w.props.visible(), false, "sin notificaciones no ocupa sitio")
  ponerNotifs([{ read: false }, { read: true }])
  assert.equal(w.props.visible(), true)
  assert.equal(w.titulo(), "1")
  assert.deepEqual(textos(w, false), ["󰂚"])
  pulsar(w)
  assert.deepEqual(anotado().map((a) => a[0]), ["alternarPanel"])
  const derecho = deTipo(w, "Gtk.GestureClick")[0]
  derecho.props.onPressed()
  assert.equal(notifd.dontDisturb, true)
  notifd.avisar("notify::dont-disturb")
  assert.deepEqual(textos(w, false), ["󰪑"])
  derecho.props.onPressed()
  notifd.avisar("notify::dont-disturb")
  assert.equal(notifd.dontDisturb, false)
  ponerNotifs([{ read: true }])
  assert.deepEqual(textos(w, false), ["󰂜"])
  ponerPanel(true)
  assert.ok(deTipo(w, "box")[0].props.cssClasses().includes("panel-open"))
  desmontar()
  assert.equal(notifd.escuchas(), 0)
})
