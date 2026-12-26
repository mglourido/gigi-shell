// runtime-state.json es el contrato con gigishell-eventd y con lib/gaming-gate.sh: si cambia un
// nombre de clave, los sondeos dejan de congelarse (o no vuelven) sin ningún error.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, ficheros, GLib, simular } from "./_falsos.ts"

const RUTA = "/falso/config/gigishell/runtime-state.json"
const [abiertos, abrir] = createState(false)
const [enFoco, enfocar] = createState<object | null>(null)
const [congelar, ponerCongelar] = createState(false)
const [ahorro, ponerAhorro] = createState(false)
const [escaner, ponerEscaner] = createState(true)
let registros = 0, escrituras = 0
simular({
  "gi://GLib": { default: { ...GLib, file_set_contents: (r: string, v: string) => { escrituras++; ficheros.set(r, v); return true } } },
  "gi://Gio": { default: { Credentials: class { get_unix_pid() { return 4321 } } } },
  "./powerState.ts": { backgroundJobsSuspended: congelar, powerSaveActive: ahorro },
  "../juegos/registro": {
    hayJuegosAbiertos: abiertos, clienteJuegoEnFoco: enFoco,
    iniciarRegistroJuegos: () => registros++,
  },
  "../../modulos/ajustes/preferences": { escanerJuegos: escaner },
})
let ahora = 1000
Date.now = () => ahora * 1000
const { initGamingState } = await import("../../../../ags/servicios/energia/gamingState.ts")
const estado = () => JSON.parse(ficheros.get(RUTA)!)

test("publica el estado al arrancar y en cada transición, sin reescribir lo mismo", () => {
  initGamingState(); initGamingState()
  assert.equal(registros, 1)
  assert.deepEqual(estado(), {
    gaming: false, gameFocused: false, lastGameFocus: 1000, gameScanner: true,
    powerSaveFreeze: false, powerSave: false, pid: 4321,
  })
  ahora = 1100; abrir(true); enfocar({})
  assert.deepEqual([estado().gaming, estado().gameFocused, estado().lastGameFocus], [true, true, 1100])
  const antes = escrituras
  ahora = 1150; enfocar({}) // otra ventana de juego: la misma transición
  assert.equal(escrituras, antes)
  ahora = 1200; enfocar(null)
  assert.deepEqual([estado().gaming, estado().gameFocused, estado().lastGameFocus], [true, false, 1200])
  ahora = 1300; abrir(false)
  assert.deepEqual([estado().gaming, estado().lastGameFocus], [false, 1200])
  ponerCongelar(true); ponerAhorro(true); ponerEscaner(false)
  assert.deepEqual([estado().powerSaveFreeze, estado().powerSave, estado().gameScanner], [true, true, false])
})

test("un foco de juego sin juegos abiertos no cuenta como jugando", () => {
  abrir(false); enfocar({ titulo: "resto" })
  assert.deepEqual([estado().gaming, estado().gameFocused], [false, false])
})
