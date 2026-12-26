// Silencio automático: cuándo se reevalúa y cuándo retira los popups que ya no tocan.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, simular } from "../../../servicios/energia/_falsos.ts"

const pendientes: (() => void)[] = []
const [revisionVentanas, revisar] = createState(0)
const [autoDndFullscreenApps, setApps] = createState<string[]>([])
const [silencioAuto, setSilencio] = createState<any>({ marca: 0 })
let condiciones = new Set<string>()
let expiraciones = 0, registros = 0
simular({
  "gi://GLib": { default: { ...GLib, idle_add: (_p: number, f: () => void) => (pendientes.push(f), pendientes.length) } },
  "gi://AstalHyprland": { default: { get_default: () => ({ get_clients: () => ["c"] }) } },
  "./detect.ts": { condicionesActivas: () => new Set(condiciones) },
  "../../../servicios/escritorios/escritorioEnfocado.ts": { idEscritorioEnfocado: () => 1 },
  "./politica.ts": { permitidaEnCondiciones: (n: any, activas: Set<string>) => !(activas.has("juego") && n.appName === "Chat") },
  "../popup/pila.ts": { expirarPopupsNoPermitidos: () => expiraciones++ },
  "../../ajustes/preferences.ts": { autoDndFullscreenApps, silencioAuto },
  "../../../servicios/juegos/registro": {
    esClienteRegistradoComoJuego: () => false, iniciarRegistroJuegos: () => registros++, revisionVentanas,
  },
})
const w = await import("../../../../../ags/modulos/notificaciones/autoDnd/watcher.ts")
const correr = () => pendientes.splice(0).forEach((f) => f())

test("arranca una vez y solo retira popups cuando algo cambia", () => {
  w.initAutoDnd(); w.initAutoDnd()
  assert.deepEqual([expiraciones, registros], [1, 1])
  assert.equal(w.notificacionPermitida({ appName: "Chat" }), true)
  revisar(1); revisar(2); revisar(3)
  assert.equal(pendientes.length, 1, "una ráfaga se evalúa una vez")
  correr()
  assert.equal(expiraciones, 1)
  condiciones = new Set(["juego"]); revisar(4); correr()
  assert.equal(expiraciones, 2)
  assert.equal(w.notificacionPermitida({ appName: "Chat" }), false)
  setApps(["x"]); correr()
  assert.equal(expiraciones, 2)
  revisar(5); setSilencio({ marca: 1 }); correr()
  assert.equal(expiraciones, 3, "cambiar la política reaplica aunque las condiciones sean las mismas")
})

test("un fallo al evaluar no deja el vigilante atascado", () => {
  console.error = () => {}
  condiciones = { [Symbol.iterator]: () => { throw new Error("x") } } as any
  revisar(6); correr()
  condiciones = new Set(); revisar(7); correr()
  assert.equal(expiraciones, 4)
})
