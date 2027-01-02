import assert from "node:assert/strict"
import { beforeEach, test } from "node:test"
import { ejecutados, execAsync, simular, sistema } from "../energia/_falsos.ts"

let fallaAlLanzar = false
simular({
  "ags/process": { execAsync: (argv: string[]) => {
    if (fallaAlLanzar) throw new Error("nvidia-smi no está instalado")
    return execAsync(argv)
  } },
})
const { leerNvidiaSmi } = await import("../../../../ags/servicios/sistema/nvidiaSmi.ts")

beforeEach(() => {
  ejecutados.length = 0
  fallaAlLanzar = false
  sistema.responder = () => "37, 2048, 8192\n"
})

test("consulta por PCI y parsea la salida CSV con o sin espacios", async () => {
  assert.deepEqual(await leerNvidiaSmi("0000:01:00.0"), {
    usoPct: 37,
    vramUsadaMb: 2048,
    vramTotalMb: 8192,
  })
  assert.deepEqual(ejecutados, [[
    "nvidia-smi", "-i", "0000:01:00.0",
    "--query-gpu=utilization.gpu,memory.used,memory.total", "--format=csv,noheader,nounits",
  ]])

  sistema.responder = () => "42,4096,8192\n"
  assert.equal((await leerNvidiaSmi("0000:01:00.0"))?.usoPct, 42)
})

test("una respuesta incompleta, N/A o VRAM total cero se convierten en ausencia de medida", async () => {
  for (const salida of ["", "[N/A], [N/A], [N/A]", "12, 100", "12, 0, 0"]) {
    sistema.responder = () => salida
    assert.equal(await leerNvidiaSmi("0000:01:00.0"), null, JSON.stringify(salida))
  }
})

test("un fallo de proceso, incluso síncrono, no rompe el sondeo", async () => {
  sistema.responder = () => { throw new Error("driver no disponible") }
  assert.equal(await leerNvidiaSmi("0000:01:00.0"), null)
  fallaAlLanzar = true
  assert.equal(await leerNvidiaSmi("0000:01:00.0"), null)
})
