// Los botones de cada notificación del panel: acciones de la app, silenciar, editar en Ajustes,
// marcar leída, descartar y pulsar el contenido. El almacén y el daemon son dobles.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, tiene, valor, widget } from "../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { anotado, espia } from "../../../_dobles.ts"
import { estado } from "../../../ajustes/_comunes.ts"

const archivoReglas = estado({ userRules: [] as any[] })

let dbus: any, laterales: any, contenido: any
if (!sinAgs) {
  const dobles: Record<string, any> = {
    "ags/modulos/notificaciones/store": {
      markRead: espia("leida"),
      getAppIcon: () => "i", getRelativeTime: () => "ahora", timeTick: estado(0),
    },
    "ags/modulos/notificaciones/rules/rulesStore": {
      rulesFile: archivoReglas, upsertUserRule: espia("guardar"), removeUserRule: espia("borrar"),
    },
    "ags/modulos/notificaciones/acciones": { invocarAccion: (n: any, id: string) => espia("accion")(n.id, id) },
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
  archivoReglas.poner({ userRules: [] })
  const montar = (read: boolean) => laterales.default({
    notificacion: { id: 3, appName: "Chat", read }, accionesAbiertas: estado(true),
    alDescartar: espia("descartar"),
  })
  const v = montar(false)
  anotado()
  const [silenciar, editar, leida, descartar] = porClase(v, "notif-action-btn")
  pulsar(silenciar)
  const [[operacion, regla]] = anotado()
  assert.equal(operacion, "guardar")
  assert.equal((regla as any).id, "user.mute.Chat")
  assert.deepEqual((regla as any).match.app, { op: "equals", value: "Chat" })
  assert.deepEqual((regla as any).effects, { suppress: true })
  archivoReglas.poner({ userRules: [regla] })
  assert.ok(tiene(silenciar, "active"))
  pulsar(silenciar)
  pulsar(editar)
  pulsar(leida)
  pulsar(descartar)
  assert.deepEqual(anotado().map((a) => a.slice(0, 3)), [
    ["borrar", "user.mute.Chat"], ["editar", 3], ["leida", 3], ["descartar", descartar],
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

test("la campana bloquea la app original aunque una regla le cambie u oculte el nombre", { skip: sinAgs }, () => {
  archivoReglas.poner({ userRules: [] })
  anotado()
  for (const appName of ["Otro", ""]) {
    const v = laterales.default({
      notificacion: { id: 4, appName, appOriginal: "Chat", read: true }, accionesAbiertas: estado(true),
      alDescartar: espia("descartar"),
    })
    pulsar(porClase(v, "notif-action-btn")[0])
    assert.equal((anotado()[0][1] as any).id, "user.mute.Chat")
  }
})
