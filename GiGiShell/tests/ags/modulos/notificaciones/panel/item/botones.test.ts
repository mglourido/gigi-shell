// Los botones de cada notificación del panel: acciones de la app, silenciar, editar en Ajustes,
// marcar leída, descartar y pulsar el contenido. El almacén y el daemon son dobles.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, tiene, valor, widget } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { anotado, espia } from "../../../_dobles.ts"
import { estado } from "../../../ajustes/_comunes.ts"

const ajustesApp = estado({} as Record<string, { muted?: boolean }>)

let dbus: any, laterales: any, contenido: any
if (!sinAgs) {
  const dobles: Record<string, any> = {
    "ags/modulos/notificaciones/store": {
      appSettings: ajustesApp, markRead: espia("leida"), updateAppSettings: espia("app"),
      getAppIcon: () => "i", getRelativeTime: () => "ahora", timeTick: estado(0),
    },
    "ags/modulos/notificaciones/panel/item/acciones": { invocarAccion: (n: any, id: string) => espia("accion")(n.id, id) },
    "ags/modulos/notificaciones/popup/logica": { obtenerAccionesVisibles: (n: any) => n.actions },
    "ags/modulos/notificaciones/settings/edicionDirecta": { abrirEdicionNotificacion: (n: any) => espia("editar")(n.id) },
    "ags/modulos/notificaciones/panel/item/IconoAplicacion": { default: () => widget("icono") },
    "ags/utilidades/tooltipSiCortado": { tooltipSiCortado: () => {} },
  }
  const RUTA = "ags/modulos/notificaciones/panel/item"
  dbus = await cargarTsx(`${RUTA}/AccionesDbus.tsx`, { dobles })
  laterales = await cargarTsx(`${RUTA}/AccionesLaterales.tsx`, { dobles })
  contenido = await cargarTsx(`${RUTA}/Contenido.tsx`, { dobles })
}

const accion = (id: string) => ({ id, label: `Acción ${id}` })

test("acciones de la app: como mucho tres; pulsar la invoca y la marca leída", { skip: sinAgs }, () => {
  assert.equal(dbus.default({ notificacion: { id: 1, actions: [] } }), null)
  const v = dbus.default({ notificacion: { id: 7, actions: ["a", "b", "c", "d"].map(accion) } })
  const botones = porClase(v, "notif-dbus-btn")
  assert.equal(botones.length, 3)
  anotado()
  pulsar(botones[1])
  assert.deepEqual(anotado(), [["accion", 7, "b"], ["leida", 7]])
})

test("acciones laterales: silenciar la app, editar, marcar leída y descartar", { skip: sinAgs }, () => {
  const silenciada = estado(false)
  const montar = (read: boolean) => laterales.default({
    notificacion: { id: 3, appName: "Chat", read }, accionesAbiertas: estado(true), silenciada,
    alDescartar: espia("descartar"),
  })
  const v = montar(false)
  anotado()
  const [silenciar, editar, leida, descartar] = porClase(v, "notif-action-btn")
  pulsar(silenciar)
  ajustesApp.poner({ Chat: { muted: true } })
  silenciada.poner(true)
  assert.ok(tiene(silenciar, "active"))
  pulsar(silenciar)
  pulsar(editar)
  pulsar(leida)
  pulsar(descartar)
  assert.deepEqual(anotado().map((a) => a.slice(0, 3)), [
    ["app", "Chat", { muted: true }], ["app", "Chat", { muted: false }], ["editar", 3], ["leida", 3], ["descartar", descartar],
  ])
  assert.equal(porClase(montar(true), "notif-action-btn").length, 3, "leída, sin «marcar leída»")
})

test("contenido: pulsarlo avisa al que lo monta y expandido enseña el cuerpo entero", { skip: sinAgs }, () => {
  const expandida = estado(false)
  const registrados: any[] = []
  const v = contenido.default({
    notificacion: { id: 1, appName: "Chat", appIcon: "", summary: "Título", body: "cuerpo", timestamp: 0 },
    resumen: "Título", cuerpo: "cuerpo", necesitaExpansion: true, expandida,
    alPulsar: espia("pulsar"), alRegistrar: (b: unknown) => registrados.push(b),
  })
  anotado()
  const [boton] = porClase(v, "notif-item-btn")
  assert.deepEqual(registrados, [boton])
  pulsar(boton)
  assert.equal(anotado()[0][0], "pulsar")
  const [cuerpo] = porClase(v, "notif-body")
  assert.equal(valor(cuerpo.props.lines), 2)
  expandida.poner(true)
  assert.equal(valor(cuerpo.props.lines), -1)
  assert.ok(tiene(boton, "expanded"))
  assert.ok(textos(v).includes("ahora"))
})
