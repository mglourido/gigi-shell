// El puente entre el veto de idle-action.sh y la suspensión falsa: entra solo con un aviso
// reciente y nuevo, y solo si hay un motivo (sustituir la suspensión real o el Wake up).
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ficheros, GLib, simular } from "./_falsos.ts"

const SENAL = "/falso/config/gigishell/idle-suspend-vetado"
const [wake, ponerWake] = createState(false)
const [alVencer, ponerAlVencer] = createState(false)
const [sustituir, ponerSustituir] = createState(false)
const [activa, ponerActiva] = createState(false)
let entradas = 0, monitores = 0
let cambiar: (evento: number) => void = () => {}
simular({
  "gi://GLib": { default: GLib },
  "gi://Gio": { default: {
    FileMonitorFlags: { NONE: 0 },
    FileMonitorEvent: { CHANGED: 0, CHANGES_DONE_HINT: 1, DELETED: 2, CREATED: 3 },
    File: { new_for_path: (r: string) => ({ monitor_file: () => {
      assert.equal(r, SENAL)
      monitores++
      return { connect: (_s: string, fn: any) => { cambiar = (e) => fn(null, null, null, e) } }
    } }) },
  } },
  "./mantenerDespierto": { mantenerDespiertoActivo: wake, suspensionFalsaAlVencer: alVencer },
  "./suspensionFalsa": { entrarSuspensionFalsa: () => { entradas++; return Promise.resolve() }, suspensionFalsaActiva: activa },
  "./powerState": { sfSustituirReal: sustituir },
})
let ahora = 5000
Date.now = () => ahora * 1000
ficheros.set(SENAL, "4999\n") // residuo de la sesión anterior, todavía "reciente"
ponerSustituir(true)
const { initPuenteWakeUp } = await import("../../../../ags/servicios/energia/wakeUpSuspensionFalsa.ts")
initPuenteWakeUp()
initPuenteWakeUp()
const avisar = (epoch: number | string, evento = 0) => { ficheros.set(SENAL, `${epoch}\n`); cambiar(evento) }
beforeEach(() => { entradas = 0; ahora += 100; ponerWake(false); ponerAlVencer(false); ponerSustituir(false); ponerActiva(false) })

test("un aviso heredado no suspende al arrancar", () => {
  ahora = 5000 // el residuo aún está dentro de la validez: solo lo frena haberlo adoptado
  ponerSustituir(true)
  cambiar(0)
  assert.deepEqual([entradas, monitores], [0, 1])
})

test("sin motivo, el veto se queda en veto", () => {
  avisar(ahora)
  ponerWake(true)
  avisar(ahora + 1)
  ponerWake(false); ponerAlVencer(true)
  avisar(ahora + 2)
  assert.equal(entradas, 0)
})

test("entra con el Wake up y su opción, o con la sustitución de la suspensión real", () => {
  ponerWake(true); ponerAlVencer(true)
  avisar(ahora, 3)
  ponerWake(false); ponerSustituir(true)
  avisar(ahora + 1, 1)
  assert.equal(entradas, 2)
})

test("ni repetidos, ni caducados, ni basura, ni borrados, ni estando ya dentro", () => {
  ponerSustituir(true)
  avisar(ahora)
  cambiar(1) // la misma escritura, segundo evento
  avisar(ahora - 31)
  avisar("no-es-un-numero")
  avisar("Infinity") // ni entra ni deja sordos los avisos siguientes
  assert.equal(entradas, 1)
  avisar(ahora + 1)
  avisar(ahora + 5, 2)
  ficheros.delete(SENAL); cambiar(0)
  ponerActiva(true); avisar(ahora + 6)
  assert.equal(entradas, 2)
})
