// La ingesta entera (reglas, deduplicación, tope, historial) con el daemon, el sonido y los popups
// sustituidos. Lo que se vigila es que ninguna notificación desaparezca sin que nadie lo pidiera.
import test from "node:test"
import assert from "node:assert/strict"
import { instalarDobles } from "../rules/dobles.ts"

const g = globalThis as any
g.__cerradas = []; g.__sonidos = []; g.__vigilando = new Map()

instalarDobles({
  // Lo que dejó guardado la sesión anterior.
  "notifications.json": {
    notifications: [{ id: 1, appName: "Editor", summary: "de ayer", body: "", timestamp: 1000, actions: [] }],
    appSettings: { Anterior: { muted: true } },
  },
  "notif-rules.json": {
    userRules: [
      { id: "user.fuera", match: { app: { op: "equals", value: "Basura" } }, effects: { suppress: true } },
      { id: "user.oculta", match: { app: { op: "equals", value: "Callada" } }, effects: { dontShow: true } },
      { id: "user.reescribe", match: { app: { op: "equals", value: "Plantilla" } },
        effects: { rewrite: { appName: "Otra", summary: "Aviso: {summary}", body: "de {app}" } } },
      { id: "user.bateria", match: { app: { op: "equals", value: "Pila" } }, effects: { conditions: ["battery-resolved"] } },
    ],
  },
}, {
  "gi://AstalNotifd": "export default { get_default: () => ({ dontDisturb: false }) }",
  "../daemon/copiaAstal.ts": "export const cerrarCopiaAstalAlTerminar = (id) => { globalThis.__cerradas.push(id) }",
  "../rules/conditions.ts": `export const getCondition = (nombre) => ({ watch: (n, resolver) => {
    globalThis.__vigilando.set(n.id, resolver)
    return () => globalThis.__vigilando.delete(n.id)
  } })`,
  "../sonido/reproductor.ts": "export const reproducirSonidoNotificacion = (e) => { globalThis.__sonidos.push(e) }",
  "../autoDnd/watcher.ts": "export const notificacionPermitida = () => true",
  "../../../servicios/energia/suspensionFalsa/dnd.ts": "export const silencioDeSuspensionFalsa = () => false",
  "../../../servicios/energia/powerState.ts": `const f = (v) => Object.assign(() => v, { get: () => v, subscribe: () => () => {} })
    export const notifProcessingSuspended = f(false), sfSilenciarNotificaciones = f(true), sfSilenciarReloj = f(false)`,
})

const { ingest } = await import("../../../../../ags/modulos/notificaciones/procesamiento/ingesta.ts")
const almacen = await import("../../../../../ags/modulos/notificaciones/store.ts")
const { alternarReglaAplicacion } = await import("../../../../../ags/modulos/notificaciones/settings/controlesAplicacion.ts")
const { upsertUserRule, removeUserRule } = await import("../../../../../ags/modulos/notificaciones/rules/rulesStore.ts")

const entrante = (id: number, appName: string, summary = `n${id}`, extra: Record<string, unknown> = {}) => ({
  id, appName, appIcon: "", summary, body: "", urgency: 1, actions: [], timestamp: 2000, diferida: false,
  hint: () => undefined, hintBool: () => false, hintsTexto: () => ({}), ...extra,
})
const lista = () => almacen.notifications.get()
const titulos = () => lista().map((n) => n.summary)
const vaciar = () => { almacen.clearAllNotifications(); g.__cerradas.length = 0; g.__sonidos.length = 0 }

test("un id que AstalNotifd repite tras reiniciarse no pisa la notificación guardada", () => {
  ingest(entrante(1, "Editor", "de hoy", { idNuevo: true }))
  assert.deepEqual(titulos(), ["de ayer", "de hoy"])
  assert.equal(new Set(lista().map((n) => n.id)).size, 2)
  assert.equal(lista()[1].id, 1) // la nueva conserva el suyo: con él se invocan sus acciones
  assert.deepEqual(g.__cerradas, [])
})

test("un reemplazo de verdad la sustituye en su sitio", () => {
  vaciar()
  ingest(entrante(10, "Editor", "uno")); ingest(entrante(11, "Editor", "otro"))
  ingest(entrante(10, "Editor", "uno, al 50 %", { idNuevo: false }))
  assert.deepEqual(titulos(), ["uno, al 50 %", "otro"])
})

test("la regla de bloqueo se aplica al alternarla y también a los avisos sin nombre", () => {
  vaciar()
  alternarReglaAplicacion("bloqueo", "Ruidosa")
  alternarReglaAplicacion("bloqueo", "Sistema")
  assert.equal(ingest(entrante(20, "Ruidosa")), null)
  assert.equal(ingest(entrante(21, "")), null)
  assert.equal(ingest(entrante(22, "Basura")), null)
  assert.deepEqual([titulos(), g.__cerradas], [[], [20, 21, 22]])
  assert.equal(g.__sonidos.length, 0)

  alternarReglaAplicacion("bloqueo", "Ruidosa")
  alternarReglaAplicacion("bloqueo", "Sistema")
  assert.ok(ingest(entrante(23, "Ruidosa")))
  assert.ok(ingest(entrante(24, "Anterior")), "el valor antiguo de muted ya no bloquea avisos")
})

test("el bloqueo gana a una regla anterior de la app que dejó «Descartar» apagado", () => {
  vaciar()
  upsertUserRule({
    id: "user.previa", name: "previa", enabled: true, priority: 100, source: "user",
    match: { app: { op: "equals", value: "Ruidosa" } }, effects: { suppress: false },
  })
  alternarReglaAplicacion("bloqueo", "Ruidosa")
  assert.equal(ingest(entrante(25, "Ruidosa")), null)
  alternarReglaAplicacion("bloqueo", "Ruidosa")
  removeUserRule("user.previa")
})

test("si una regla renombra u oculta la app, se guarda el nombre con el que casan las reglas", () => {
  vaciar()
  for (const [id, nombre] of [[26, "Otro"], [27, ""]] as const) {
    upsertUserRule({
      id: "user.nombre", name: "nombre", enabled: true, priority: 100, source: "user",
      match: { app: { op: "equals", value: "Renombrada" } }, effects: { rewrite: { appName: nombre } },
    })
    const n = ingest(entrante(id, "Renombrada"))
    assert.deepEqual([n?.appName, n?.appOriginal], [nombre, "Renombrada"])
  }
  removeUserRule("user.nombre")
  assert.equal(ingest(entrante(28, "Renombrada"))?.appOriginal, undefined)
})

test("la que repite título sustituye a la anterior y suelta su copia", () => {
  vaciar()
  ingest(entrante(30, "Editor", "Guardado")); ingest(entrante(31, "Editor", "Guardado"))
  assert.deepEqual(lista().map((n) => n.id), [31])
  assert.deepEqual(g.__cerradas, [30])
})

test("el tope de 200 se aplica también en memoria y suelta lo que sale", () => {
  vaciar()
  for (let id = 100; id < 305; id++) ingest(entrante(id, "Editor", `n${id}`))
  assert.equal(lista().length, 200)
  assert.equal(lista()[0].id, 105)
  assert.deepEqual(g.__cerradas, [100, 101, 102, 103, 104])
})

test("oculta y diferida van al panel sin popup; la diferida, además, sin sonido", () => {
  vaciar()
  assert.equal(ingest(entrante(40, "Callada")), null)
  assert.equal(g.__sonidos.length, 1)
  assert.equal(ingest(entrante(3_000_000_000, "Editor", "con AGS caído", { diferida: true })), null)
  assert.equal(g.__sonidos.length, 1)
  assert.deepEqual(titulos(), ["n40", "con AGS caído"])
})

test("la condición retira su notificación y al borrarla deja de vigilar", () => {
  vaciar()
  ingest(entrante(50, "Pila", "baja")); g.__vigilando.get(50)()
  assert.deepEqual(titulos(), [])
  ingest(entrante(51, "Pila", "otra")); almacen.removeNotification(51)
  assert.equal(g.__vigilando.size, 0)
})

test("la reescritura usa los campos originales en título, cuerpo y app", () => {
  vaciar()
  ingest(entrante(60, "Plantilla", "hola"))
  assert.deepEqual(lista().map((n) => [n.appName, n.summary, n.body]), [["Otra", "Aviso: hola", "de Plantilla"]])
})

test("reemplazar la primera no duplica ni pierde las que van detrás", () => {
  vaciar()
  for (const id of [70, 71, 72]) ingest(entrante(id, "Editor"))
  ingest(entrante(70, "Editor", "nueva", { idNuevo: false }))
  assert.deepEqual(titulos(), ["nueva", "n71", "n72"])
})

test("lo que sale por el tope deja de vigilarse", () => {
  vaciar()
  ingest(entrante(80, "Pila", "vigilada"))
  for (let id = 500; id < 700; id++) ingest(entrante(id, "Editor", `n${id}`))
  assert.equal(g.__vigilando.size, 0)
})
