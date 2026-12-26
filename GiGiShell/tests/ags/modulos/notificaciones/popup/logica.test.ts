import test from "node:test"
import assert from "node:assert/strict"
import {
  acotarDuracionPopup, anulaEvento, calcularDuracionPopup, claveAgrupacion, esObsoletaEnCola,
  insertarPorPrioridad, resolverAccionesPopup, sonIdenticas, crearResumenRafaga,
} from "../../../../../ags/modulos/notificaciones/popup/logica.ts"

const aviso = (extra: Record<string, unknown> = {}) => ({
  id: 1, appName: "Editor", appIcon: "", summary: "Hola", body: "", timestamp: 1000, read: false,
  urgency: 1, actions: [] as { id: string; label: string }[], meta: {} as any, ...extra,
}) as any
const accion = (id: string, label = id) => ({ id, label })

test("la duración: regla del usuario, luego familia con suelo, siempre entre 1 y 60 s", () => {
  const d = { normal: 5000, sistema: 10000, conAcciones: 20000 }
  assert.equal(calcularDuracionPopup(aviso({ expireTimeout: 30000 }), d), 5000)
  assert.equal(calcularDuracionPopup(aviso({ source: "system" }), d), 10000)
  assert.equal(calcularDuracionPopup(aviso({ source: "system", expireTimeout: 100 }), d), 10000)
  assert.equal(calcularDuracionPopup(aviso({ actions: [accion("a")], expireTimeout: 9e9 }), d), 60000)
  // `meta.popupMs` baja del suelo de su familia; un 200 de un JSON tocado a mano no hace parpadear.
  assert.equal(calcularDuracionPopup(aviso({ source: "system", meta: { popupMs: 3000 } }), d), 3000)
  assert.equal(calcularDuracionPopup(aviso({ meta: { popupMs: 200 } }), d), 1000)
  assert.equal(acotarDuracionPopup(Number.NaN), 5500)
})

test("acciones: ni «default» ni vacías, tres como mucho; con una sola no hay botones", () => {
  const una = resolverAccionesPopup(aviso({ actions: [accion("default", "Abrir"), accion("a"), accion("b", "  ")] }))
  assert.deepEqual([una.principal?.id, una.botones.length, una.mostrarPista], ["a", 0, true])
  const muchas = resolverAccionesPopup(aviso({ actions: ["a", "b", "c", "d"].map((x) => accion(x)) }))
  assert.deepEqual(muchas.botones.map((b) => b.id), ["a", "b", "c"])
  assert.equal(muchas.mostrarPista, false)
})

test("la cola ordena por prioridad sin alterar la llegada, y solo lo crítico no caduca", () => {
  const cola: any[] = []
  for (const n of [
    aviso({ id: 1, urgency: 0 }), aviso({ id: 2 }), aviso({ id: 3, urgency: 2 }),
    aviso({ id: 4, actions: [accion("a")] }), aviso({ id: 5 }), aviso({ id: 6, source: "alarm" }),
  ]) insertarPorPrioridad(cola, n)
  assert.deepEqual(cola.map((n) => n.id), [3, 6, 4, 2, 5, 1])
  assert.deepEqual(cola.filter((n) => !esObsoletaEnCola(n, 1000 + 31_000)).map((n) => n.id), [3, 6])
})

test("un aviso del sistema anula al suyo y comparte tarjeta por id, no por título", () => {
  const cargando = aviso({ event: "bateria.cargando" })
  assert.equal(anulaEvento(cargando, aviso({ event: "bateria.baja" })), true)
  assert.equal(anulaEvento(cargando, aviso()), false)
  assert.equal(claveAgrupacion(cargando, false), "evento:bateria.cargando")
  assert.equal(claveAgrupacion(aviso(), false), null)
  assert.equal(claveAgrupacion(aviso(), true), "conversacion:Editor|Hola")
  assert.equal(claveAgrupacion(aviso({ summary: "" }), true), null)
})

test("idénticas solo si coinciden app, título y cuerpo", () => {
  const a = aviso({ body: "x" })
  assert.equal(sonIdenticas(a, aviso({ id: 2, body: "x" })), true)
  for (const distinto of [{ appName: "Otra" }, { summary: "Adiós" }, { body: "y" }]) {
    assert.equal(sonIdenticas(a, aviso({ body: "x", ...distinto })), false, JSON.stringify(distinto))
  }
})

test("dos avisos del sistema sin relación no se anulan", () => {
  assert.equal(anulaEvento(aviso({ event: "bateria.cargando" }), aviso({ event: "usb.conectado" })), false)
})

test("el resumen de ráfaga es pasajero, mudo y no entra en el historial", () => {
  const r = crearResumenRafaga(9, 30)
  assert.deepEqual([r.id, r.read, r.meta.lifetime, r.meta.noHistory, r.meta.muteAudio, r.meta.dontShow],
    [9, false, "timed", true, true, false])
  assert.match(r.body, /30/)
})
