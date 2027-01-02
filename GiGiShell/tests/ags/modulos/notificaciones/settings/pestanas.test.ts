// Las pestañas de Ajustes > Notificaciones: cambiar de pestaña, activar o editar reglas, silenciar o
// bloquear una app, su color, el historial (crear regla, borrar con confirmación) y los eventos de
// sistema. Los almacenes son dobles: no se escribe ninguna regla real.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, porClase, pulsar, textos, tiene, valor, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, boton, deTipo, desmontar, espia, sinRestos } from "../../_dobles.ts"
import { estado } from "../../ajustes/_comunes.ts"
import t from "../../../../../ags/textos/ajustes/notificaciones.json" with { type: "json" }
import s from "../../../../../ags/textos/ajustes/notificaciones-sistema.json" with { type: "json" }

const regla = (id: string, app: string, extra = {}) => ({
  id, name: `Regla ${id}`, enabled: true, priority: 1, source: "user", match: { app: { op: "equals", value: app } },
  effects: { suppress: true }, ...extra,
})
let reglas: any[] = []
const archivoReglas = estado({ userRules: [] as any[] })
const historial = estado([] as any[])
const appAjustes = estado({} as Record<string, any>)
const conflicto = estado(null as any)
const enEdicion = estado(null as any)
const sistema = estado({ silenciados: [] as string[] })
const eventos = [{ id: "disco.fallo", nombre: "Fallo de disco", origen: "smartd" }, { id: "usb.nuevo", nombre: "USB nuevo", origen: "udev" }]

const m: Record<string, any> = {}
if (!sinAgs) {
  const hueco = (nombre: string) => ({ default: (p: any) => widget(nombre, p) })
  const RUTA = "ags/modulos/notificaciones"
  const dobles: Record<string, any> = {
    [`${RUTA}/rules/rulesStore`]: {
      rulesFile: archivoReglas, allRules: () => reglas,
      upsertUserRule: espia("guardar"), removeUserRule: espia("borrar"), setBuiltinOverride: espia("sobrescribir"),
    },
    [`${RUTA}/history/historyStore`]: { historyEntries: historial, cleanHistory: espia("depurar"), clearHistory: espia("vaciar") },
    [`${RUTA}/store`]: {
      appSettings: appAjustes, updateAppSettings: espia("ajustesApp"), getAppIcon: () => "i",
      resolveAppColor: () => "#112233", getRelativeTime: () => "ahora",
    },
    [`${RUTA}/daemon/comprobacion`]: { notifDaemonConflict: conflicto },
    [`${RUTA}/daemon/BannerConflicto`]: { default: () => widget("conflicto") },
    [`${RUTA}/rules/catalogoSistema`]: { catalogoPorCategoria: () => [{ nombre: "Hardware", eventos }] },
    [`${RUTA}/rules/sistemaStore`]: {
      archivoSistema: sistema, efectosEvento: (id: string, a: any) => ({ suppress: a.silenciados.includes(id) }),
      eventoPersonalizado: (id: string, a: any) => a.silenciados.includes(id), alternarSilencio: espia("silenciar"),
      reglaDeEvento: (id: string) => regla(id, "x", { source: "system" }),
    },
    [`${RUTA}/settings/RuleEditor`]: hueco("RuleEditor"),
    [`${RUTA}/settings/ColorPicker`]: hueco("ColorPicker"),
    [`${RUTA}/settings/edicionDirecta`]: { reglaEnEdicion: enEdicion, cerrarEdicionNotificacion: espia("cerrarEdicion") },
  }
  const cargar = async (r: string) => (dobles[`${RUTA}/${r}`] = await cargarTsx(`${RUTA}/${r}.tsx`, { dobles }))
  dobles["ags/componentes/EmptyState"] = await cargarTsx("ags/componentes/EmptyState.tsx", { dobles })
  dobles[`${RUTA}/settings/AppFilterBar`] = await cargar("settings/AppFilterBar")
  for (const n of ["RulesTab", "AppsTab", "HistoryTab", "SistemaTab"]) m[n] = await cargar(`settings/${n}`)
  for (const n of ["GeneralTab"]) dobles[`${RUTA}/settings/${n}`] = { default: () => widget(n) }
  for (const n of ["AppsTab", "HistoryTab", "RulesTab", "SistemaTab"]) dobles[`${RUTA}/settings/${n}`] = { default: () => widget(n) }
  dobles["ags/modulos/ajustes/componentes"] = { TituloSeccion: () => widget("titulo") }
  m.Tabs = await cargarTsx(`${RUTA}/settings/SettingsTabs.tsx`, { dobles })
}

const editor = (v: any) => deTipo(v, "RuleEditor")[0]
const fila = (v: any, texto: string) => porClase(v, "re-row").find((f) => textos(f, false).includes(texto))!

test("las cinco pestañas y la edición directa de una regla", { skip: sinAgs }, () => {
  const v = m.Tabs.default()
  const hay = () => ["GeneralTab", "AppsTab", "SistemaTab", "HistoryTab", "RulesTab"].filter((n) => deTipo(v, n).length)
  assert.deepEqual(hay(), ["GeneralTab"])
  const p = t.pestanas
  for (const [texto, esperada] of [[p.apps, "AppsTab"], [p.sistema, "SistemaTab"], [p.sinReglas, "HistoryTab"],
    [p.reglas, "RulesTab"], [p.general, "GeneralTab"]]) {
    pulsar(boton(v, texto))
    assert.deepEqual(hay(), [esperada])
    assert.ok(tiene(boton(v, texto), "active"))
  }
  anotado()
  enEdicion.poner(regla("r9", "x"))
  assert.equal(editor(v).props.rule.id, "r9")
  editor(v).props.onClose()
  assert.equal(anotado()[0][0], "cerrarEdicion")
  enEdicion.poner(null)
  assert.deepEqual(hay(), ["GeneralTab"])
  desmontar()
})

test("reglas: activar, desactivar, editar, filtrar y nueva; las de sistema no salen", { skip: sinAgs }, () => {
  reglas = [regla("a", "Chat"), regla("b", "Correo", { source: "builtin", enabled: false }), regla("c", "X", { source: "system" })]
  const v = m.RulesTab.default()
  anotado()
  assert.equal(textos(v).includes("Regla c"), false)
  pulsar(porClase(fila(v, "Regla a"), "re-toggle")[0])
  pulsar(porClase(fila(v, "Regla b"), "re-toggle")[0])
  assert.deepEqual(anotado(), [["guardar", { ...reglas[0], enabled: false }], ["sobrescribir", "b", { enabled: true }]])
  reglas = [...reglas, regla("d", "Chat")]
  archivoReglas.poner({ userRules: reglas })
  assert.ok(textos(v).includes("Regla d"), "se refresca al cambiar el fichero")
  pulsar(porClase(v, "np-filter-chip").find((c) => textos(c, false).includes("Correo")))
  assert.equal(valor(fila(v, "Regla a").props.visible), false)
  assert.equal(valor(fila(v, "Regla b").props.visible), true)
  pulsar(porClase(fila(v, "Regla b"), "re-edit-btn")[0])
  assert.equal(editor(v).props.rule.id, "b")
  editor(v).props.onClose()
  assert.equal(editor(v), undefined)
  pulsar(boton(v, t.reglas.nueva))
  assert.match(editor(v).props.rule.id, /^user\.\d+$/)
  assert.deepEqual(editor(v).props.rule.match, {})
  reglas = []
  desmontar()
})

test("apps: silenciar y bloquear crean su regla y repetir la quita; el color se guarda", { skip: sinAgs }, () => {
  reglas = []
  archivoReglas.poner({ userRules: reglas })
  historial.poner([])
  const v = m.AppsTab.default()
  assert.ok(textos(v).includes(t.apps.vacio))
  historial.poner([{ app: "Chat" }, { app: "Chat" }, { app: "Aviso" }])
  anotado()
  assert.deepEqual(porClase(v, "ns-app-name").map((n) => valor(n.props.label)), ["Aviso", "Chat"])
  const fila = () => porClase(v, "ns-app-row")[1]
  const botones = () => porClase(fila(), "ns-mute-btn")
  pulsar(botones()[0])
  pulsar(botones()[1])
  const [silencio, bloqueo] = anotado().map((a) => a[1] as any)
  assert.ok(silencio.effects.muteAudio && !silencio.effects.suppress)
  assert.ok(bloqueo.effects.suppress)
  assert.deepEqual(silencio.match.app, { op: "equals", value: "Chat" })
  reglas = [silencio, bloqueo]
  archivoReglas.poner({ userRules: reglas })
  assert.ok(tiene(botones()[0], "muted") && tiene(botones()[1], "muted"))
  pulsar(botones()[0])
  pulsar(botones()[1])
  assert.deepEqual(anotado(), [["borrar", silencio.id], ["borrar", bloqueo.id]])

  assert.equal(deTipo(v, "ColorPicker").length, 0)
  pulsar(porClase(fila(), "ns-color-btn")[0])
  const [picker] = deTipo(v, "ColorPicker")
  picker.props.onChange("#abcdef")
  assert.deepEqual(anotado(), [["ajustesApp", "Chat", { color: "#abcdef" }]])
  pulsar(porClase(fila(), "ns-color-btn")[0])
  assert.equal(deTipo(v, "ColorPicker").length, 0)
  reglas = []
  desmontar()
})

test("historial: depura al abrir, crea regla desde una entrada y borrar pide confirmar", { skip: sinAgs }, () => {
  historial.poner([])
  anotado()
  const v = m.HistoryTab.default()
  assert.equal(anotado()[0][0], "depurar")
  assert.ok(textos(v).includes(t.sinReglas.vacio))
  conflicto.poner({ quien: "otro" })
  assert.equal(deTipo(v, "conflicto").length, 1)
  conflicto.poner(null)
  historial.poner([{ app: "Chat", summary: "Hola", count: 3, lastSeen: 0, sampleBody: "cuerpo" }])
  pulsar(boton(v, t.sinReglas.borrar))
  assert.deepEqual(anotado(), [])
  pulsar(boton(v, t.sinReglas.borrarConfirmar))
  assert.deepEqual(anotado(), [["vaciar"]])
  pulsar(boton(v, t.sinReglas.crearRegla))
  assert.deepEqual(editor(v).props.rule.match,
    { app: { op: "equals", value: "Chat" }, summary: { op: "contains", value: "Hola" }, body: { op: "contains", value: "cuerpo" } })
  editor(v).props.onClose()
  assert.equal(anotado()[0][0], "depurar")
  historial.poner([])
  desmontar()
})

test("sistema: silenciar un evento, editarlo y buscar", { skip: sinAgs }, () => {
  const v = m.SistemaTab.default()
  anotado()
  pulsar(porClase(fila(v, "Fallo de disco"), "re-toggle")[0])
  assert.deepEqual(anotado(), [["silenciar", "disco.fallo"]])
  sistema.poner({ silenciados: ["disco.fallo"] })
  assert.ok(!tiene(porClase(fila(v, "Fallo de disco"), "re-toggle")[0], "active"))
  assert.ok(textos(fila(v, "Fallo de disco")).includes(s.pestana.silenciado))
  assert.ok(!textos(fila(v, "USB nuevo")).includes(s.pestana.silenciado))
  const [buscador] = deTipo(v, "Gtk.Entry")
  const buscar = (q: string) => { buscador.text = q; buscador.props.onChanged(buscador) }
  const nombres = () => porClase(v, "re-row-name").map((n) => valor(n.props.label))
  buscar("  UDEV ")
  assert.deepEqual(nombres(), ["USB nuevo"])
  buscar("disco.fallo")
  assert.deepEqual(nombres(), ["Fallo de disco"])
  buscar("zzz")
  assert.ok(textos(v).includes(s.pestana.vacio))
  buscar("")
  pulsar(porClase(fila(v, "USB nuevo"), "re-edit-btn")[0])
  assert.equal(editor(v).props.rule.id, "usb.nuevo")
  sistema.poner({ silenciados: [] })
  desmontar()
})

test("las pestañas de reglas y aplicaciones no se quedan suscritas al cerrarse", { skip: sinAgs }, () => {
  sinRestos(() => { m.RulesTab.default(); m.AppsTab.default() })
})
