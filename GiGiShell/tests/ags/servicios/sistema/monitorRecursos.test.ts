import assert from "node:assert/strict"
import { beforeEach, test } from "node:test"
import { ejecutados, execAsync, simular } from "../energia/_falsos.ts"

let fallaAlLanzar = false
simular({
  "ags/process": { execAsync: (argv: string[]) => {
    if (fallaAlLanzar) throw new Error("no se pudo lanzar kitty")
    return execAsync(argv)
  } },
  "../../utilidades/prioridadNormal": {
    prioridadNormal: (argv: string[]) => ["nice", "-n", "6", ...argv],
  },
})
const { abrirMonitorDeRecursos } = await import("../../../../ags/servicios/sistema/monitorRecursos.ts")

beforeEach(() => {
  ejecutados.length = 0
  fallaAlLanzar = false
})

test("abre btop en kitty y normaliza la prioridad heredada", async () => {
  await abrirMonitorDeRecursos()
  assert.deepEqual(ejecutados, [["nice", "-n", "6", "kitty", "--class", "floating_terminal", "-e", "btop"]])
})

test("un binario ausente produce un rechazo asíncrono que la interfaz puede capturar", async () => {
  fallaAlLanzar = true
  let apertura!: Promise<string>
  assert.doesNotThrow(() => { apertura = abrirMonitorDeRecursos() })
  await assert.rejects(apertura, /no se pudo lanzar kitty/)
})
