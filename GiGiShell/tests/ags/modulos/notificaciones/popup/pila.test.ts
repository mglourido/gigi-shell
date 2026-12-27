// La pila de popups con GTK sustituido: lo que importa es que toda tarjeta que se pone acabe
// quitándose y que las críticas no se pierdan.
import test from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, relojes, simular, vencer } from "../../../servicios/energia/_falsos.ts"

interface Tarjeta { id: number; summary: string; contador: number; cursor: (dentro: boolean) => void }
let enPantalla: any[] = []
let creadas = 0
const vaciadas = new Set<unknown>()
const contenedor = {
  get_first_child: () => enPantalla[0] ?? null,
  append: (w: any) => { enPantalla.push(w) },
  remove: (w: any) => { enPantalla = enPantalla.filter((x) => x !== w) },
  insert_child_after: (w: any, anterior: any) => { enPantalla.splice(anterior ? enPantalla.indexOf(anterior) + 1 : 0, 0, w) },
}
const [panelVisible, setPanelVisible] = createState(false)
const fijo = (v: unknown) => ({ get: () => v })

simular({
  "ags": { createState, createRoot: (fn: (d: () => void) => unknown) => fn(() => {}) },
  "ags/gtk4": { Gdk: {}, Gtk: { Orientation: { VERTICAL: 1 } } },
  "gi://GLib": { default: GLib },
  "./ElementoPopup.tsx": {
    default: (p: any) => {
      const tarjeta = {
        id: p.notificacion.id, summary: p.notificacion.summary, contador: p.contador, cursor: p.alCambiarCursor,
        set_visible: () => {}, measure: () => [0, 64], get_prev_sibling: () => enPantalla[enPantalla.indexOf(tarjeta) - 1] ?? null,
      }
      creadas++
      p.registrarDescarte(() => p.alDescartar(), () => {})
      return tarjeta
    },
  },
  "../../../utilidades/vaciarWidget.ts": { vaciarArbol: (w: unknown) => vaciadas.add(w) },
  "../store": { notifPanelVisible: panelVisible },
  "../../ajustes/preferences.ts": {
    popupDuracionNormalMs: fijo(5000), popupDuracionSistemaMs: fijo(10000), popupDuracionAccionesMs: fijo(20000),
    popupsConversacion: fijo(["charla"]),
  },
})

const pila = await import("../../../../../ags/modulos/notificaciones/popup/pila.ts")
pila.configurarPilaPopups(contenedor as any, { get_geometry: () => ({ height: 1000 }) } as any, 16)

const aviso = (id: number, summary = `n${id}`, extra: Record<string, unknown> = {}) => ({
  id, appName: "Editor", appIcon: "", summary, body: "", timestamp: Date.now(), read: false, urgency: 1,
  actions: [], meta: {}, ...extra,
}) as any
const visto = () => (enPantalla as Tarjeta[]).map((t) => `${t.id}:${t.summary}${t.contador > 1 ? `×${t.contador}` : ""}`)
/** Vence temporizadores hasta que no quede ninguno: tras ello no puede quedar nada en pantalla. */
function agotar(): void {
  for (let i = 0; i < 50 && relojes.size; i++) vencer()
  assert.deepEqual(visto(), [], "quedan tarjetas que nada va a cerrar")
  assert.equal(vaciadas.size, creadas, "una tarjeta retirada sin vaciar se queda en memoria para siempre")
}

test("cinco a la vez como mucho; el resto entra al irse las primeras", () => {
  for (let id = 1; id <= 7; id++) pila.agregarPopup(aviso(id))
  assert.equal(enPantalla.length, 3) // con 64 px por tarjeta manda el presupuesto de altura
  vencer()
  assert.deepEqual(visto(), ["4:n4", "5:n5", "6:n6"])
  agotar()
})

test("bajo el cursor no se va; se cierra al salir", () => {
  pila.agregarPopup(aviso(10))
  enPantalla[0].cursor(true)
  vencer()
  assert.equal(enPantalla.length, 1)
  enPantalla[0].cursor(false)
  agotar()
})

test("una idéntica no repite tarjeta y la misma conversación la sustituye contando", () => {
  pila.agregarPopup(aviso(20, "Ana", { appName: "Charla", body: "uno" }))
  pila.agregarPopup(aviso(21, "Ana", { appName: "Charla", body: "uno" }))
  pila.agregarPopup(aviso(22, "Ana", { appName: "Charla", body: "dos" }))
  assert.deepEqual(visto(), ["22:Ana×2"])
  agotar()
})

test("un reemplazo por id que además coincide con otra tarjeta no deja ninguna huérfana", () => {
  pila.agregarPopup(aviso(30, "a", { event: "usb.conectado" }))
  pila.agregarPopup(aviso(31, "b", { event: "usb.expulsado" }))
  // `notify-send -r 31` con el evento de la primera tarjeta.
  pila.agregarPopup(aviso(31, "c", { event: "usb.conectado" }))
  agotar()
})

test("lo mismo con la segunda todavía en cola", () => {
  for (let id = 40; id <= 42; id++) pila.agregarPopup(aviso(id, `n${id}`, id === 40 ? { event: "usb.conectado" } : {}))
  pila.agregarPopup(aviso(43, "espera"))
  pila.agregarPopup(aviso(43, "nuevo", { event: "usb.conectado" }))
  agotar()
})

test("con el panel abierto no se pinta; al cerrarlo sale lo que esperaba", () => {
  setPanelVisible(true)
  pila.agregarPopup(aviso(50))
  assert.deepEqual(visto(), [])
  setPanelVisible(false)
  pila.actualizarMargenPila(16)
  assert.deepEqual(visto(), ["50:n50"])
  agotar()
})

test("una ráfaga limpia la pila, pero no se lleva las críticas", () => {
  pila.agregarPopup(aviso(60, "crítica", { urgency: 2 }))
  pila.agregarPopup(aviso(61))
  pila.agregarPopup(aviso(62))
  pila.agregarPopup(aviso(63, "alarma en cola", { source: "alarm" }))
  pila.reiniciarPilaPorRafaga()
  assert.deepEqual(visto().sort(), ["60:crítica", "63:alarma en cola"])
  agotar()
})

test("una crítica sin sitio desaloja a una normal, sin que se cuele la que esperaba", () => {
  for (let id = 70; id <= 73; id++) pila.agregarPopup(aviso(id))
  pila.agregarPopup(aviso(74, "urgente", { urgency: 2 }))
  assert.equal(enPantalla.length, 3)
  assert.equal(visto().filter((t) => t === "74:urgente").length, 1)
  assert.ok(!visto().includes("73:n73"))
  agotar()
})

test("lo que envejece en la cola no sale, aunque sea lo primero de ella", () => {
  for (let id = 80; id <= 82; id++) pila.agregarPopup(aviso(id))
  pila.agregarPopup(aviso(83, "viejo", { timestamp: Date.now() - 31_000 }))
  vencer()
  assert.deepEqual(visto(), [])
  agotar()
})

test("la conversación que aún espera se sustituye y suma", () => {
  for (let id = 90; id <= 92; id++) pila.agregarPopup(aviso(id))
  pila.agregarPopup(aviso(93, "Luis", { appName: "Charla", body: "uno" }))
  pila.agregarPopup(aviso(94, "Luis", { appName: "Charla", body: "dos" }))
  pila.agregarPopup(aviso(95, "Luis", { appName: "Charla", body: "tres" }))
  vencer()
  assert.deepEqual(visto(), ["95:Luis×3"])
  agotar()
})

test("al silenciarse se va lo que ya no pasa, en pantalla y en cola", () => {
  for (let id = 100; id <= 104; id++) pila.agregarPopup(aviso(id))
  pila.expirarPopupsNoPermitidos((n) => n.id !== 101 && n.id !== 103)
  assert.deepEqual(visto(), ["100:n100", "102:n102", "104:n104"])
  agotar()
})

test("sustituir una tarjeta no deja que la de la cola se cuele en su hueco", () => {
  for (let id = 110; id <= 113; id++) pila.agregarPopup(aviso(id))
  pila.agregarPopup(aviso(111, "editada"))
  assert.deepEqual(visto(), ["110:n110", "111:editada", "112:n112"])
  agotar()
})

test("al cambiar de monitor las tarjetas a la vista pasan a la pila nueva", () => {
  let nuevas: any[] = []
  const otra = { ...contenedor, append: (w: any) => { nuevas.push(w) } }
  pila.agregarPopup(aviso(90))
  pila.agregarPopup(aviso(91))
  pila.configurarPilaPopups(otra as any, { get_geometry: () => ({ height: 1000 }) } as any, 16)
  assert.deepEqual(enPantalla, [], "no se queda nada en la pila del monitor quitado")
  assert.deepEqual(nuevas.map((t) => t.id), [90, 91], "en el mismo orden")
})
