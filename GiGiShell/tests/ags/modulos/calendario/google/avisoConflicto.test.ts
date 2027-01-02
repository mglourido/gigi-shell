import assert from "node:assert/strict"
import { after, beforeEach, test } from "node:test"
import { ejecutados, execAsync, simular, sistema, turno } from "../../../servicios/energia/_falsos.ts"

let fallaAlLanzar = false
const advertencias: unknown[][] = []
const warnOriginal = console.warn
simular({
  "ags/process": { execAsync: (argv: string[]) => {
    if (fallaAlLanzar) throw new Error("notify-send no está instalado")
    return execAsync(argv)
  } },
})
const { avisarConflicto } = await import("../../../../../ags/modulos/calendario/google/avisoConflicto.ts")
after(() => { console.warn = warnOriginal })

beforeEach(() => {
  ejecutados.length = 0
  advertencias.length = 0
  fallaAlLanzar = false
  sistema.responder = () => ""
  console.warn = (...args: unknown[]) => { advertencias.push(args) }
})

test("notifica el conflicto con su categoría y cuerpo como argumentos separados", () => {
  const cuerpo = "Cambió el evento; $(esto no es una orden)"
  avisarConflicto(cuerpo)
  assert.deepEqual(ejecutados, [[
    "notify-send", "-a", "Calendario", "-i", "x-office-calendar",
    "-h", "string:x-gigishell-source:system",
    "-h", "string:x-gigishell-event:calendario.conflicto",
    "Cambios en Google Calendar", cuerpo,
  ]])
})

test("los fallos síncronos y asíncronos se registran sin escaparse al formulario", async () => {
  fallaAlLanzar = true
  assert.doesNotThrow(() => avisarConflicto("conflicto síncrono"))
  fallaAlLanzar = false
  sistema.responder = () => { throw new Error("sin DBus") }
  assert.doesNotThrow(() => avisarConflicto("conflicto asíncrono"))
  await turno()
  assert.equal(advertencias.length, 2)
  assert.ok(advertencias.every(([prefijo]) => prefijo === "[google-calendar] no se pudo avisar del conflicto:"))
})
