// La fila de una notificación montada: pulsar, clic derecho, casilla de selección y descartar.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, valor, widget } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { relojes, vencer } from "../../../../servicios/energia/_falsos.ts"
import { anotado, deTipo, desmontar, espia } from "../../../_dobles.ts"
import { estado } from "../../../ajustes/_comunes.ts"

const eligiendo = estado(false)
const elegidas = estado(new Set<number>())
let partes: any = {}

let m: any
if (!sinAgs) {
  const parte = (nombre: string) => ({ default: (p: any) => { partes[nombre] = p; return widget(nombre) } })
  const RUTA = "ags/modulos/notificaciones/panel/item"
  m = await cargarTsx(`${RUTA}/ItemNotificacion.tsx`, {
    dobles: {
      [`${RUTA}/AccionesDbus`]: parte("dbus"),
      [`${RUTA}/AccionesLaterales`]: parte("laterales"),
      [`${RUTA}/Contenido`]: parte("contenido"),
      "ags/modulos/notificaciones/acciones": { invocarAccion: (n: any, id: string) => espia("accion")(n.id, id) },
      [`${RUTA}/estado`]: { usarExpansionItemNotificacion: () => ({ alternar: espia("expandir"), restaurarFoco: () => {}, expandida: estado(false), registrarBoton: () => {} }) },
      "ags/modulos/notificaciones/store": {
        appSettings: estado({}), markRead: espia("leida"), removeNotification: espia("quitar"), resolveNotifColor: () => "#112233",
        selectedIds: elegidas, selectionMode: eligiendo, setSelectedIds: (s: Set<number>) => { espia("elegir")([...s]); elegidas.poner(s) },
      },
    },
  })
}

test("pulsar lee, expande e invoca; en selección solo marca; descartar quita tras la animación", { skip: sinAgs }, () => {
  relojes.clear()
  const v = m.default({ notif: { id: 4, appName: "Chat", summary: "t", body: "a\nb\nc", read: false } })
  anotado()
  partes.contenido.alPulsar()
  assert.deepEqual(anotado(), [["leida", 4], ["expandir"], ["accion", 4, "default"]])

  const derecho = deTipo(v, "Gtk.GestureClick")[0]
  const abiertas = () => valor(partes.laterales.accionesAbiertas)
  derecho.props.onPressed()
  assert.equal(abiertas(), true)
  derecho.props.onPressed()
  assert.equal(abiertas(), false)

  eligiendo.poner(true)
  partes.contenido.alPulsar()
  assert.deepEqual(anotado(), [["elegir", [4]]])
  pulsar(porClase(v, "notif-checkbox")[0])
  assert.deepEqual(anotado(), [["elegir", []]])
  eligiendo.poner(false)

  partes.laterales.alDescartar()
  assert.equal(valor(v.props.visible), false)
  assert.deepEqual(anotado(), [], "aún no se borra")
  vencer()
  assert.deepEqual(anotado(), [["quitar", 4]])
  desmontar()
  assert.equal(relojes.size, 0)
})
