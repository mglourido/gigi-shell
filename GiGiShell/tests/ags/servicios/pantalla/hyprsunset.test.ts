import assert from "node:assert/strict"
import { test } from "node:test"
import { bombear, ejecutados, execAsync, GLib, simular, sistema } from "../energia/_falsos.ts"

let salir: (() => void) | undefined
let valores = { temperature: 6000, gamma: 100 }
const arranques: string[][] = []

simular({
  "ags/process": { execAsync },
  "gi://GLib": { default: GLib },
  "gi://Gio": { default: {
    SubprocessFlags: { STDOUT_SILENCE: 1 },
    Subprocess: { new: (argv: string[]) => {
      arranques.push(argv)
      valores = { temperature: Number(argv[2]), gamma: Number(argv[4]) }
      return {
        wait_async: (_cancelable: unknown, alSalir: () => void) => { salir = alSalir },
        wait_finish: () => true,
      }
    } },
  } },
})

const { crearControlHyprsunset } = await import("../../../../ags/servicios/pantalla/hyprsunset.ts")

function responder(argv: string[]) {
  if (argv[0] === "bash") {
    salir?.()
    salir = undefined
    return ""
  }
  const canal = argv[2] as keyof typeof valores
  if (argv.length === 3) return String(valores[canal])
  valores[canal] = Number(argv[3])
  return "ok"
}

function preparar() {
  arranques.length = 0
  ejecutados.length = 0
  salir = undefined
  sistema.responder = responder
  return crearControlHyprsunset()
}

test("limpia un proceso heredado aunque la luz arranque apagada", async () => {
  const aplicar = preparar()
  await aplicar(null, 1)
  await aplicar(null, 1)
  assert.equal(ejecutados.length, 1)
  assert.match(ejecutados[0][2], /pkill .* -x hyprsunset/)
  assert.deepEqual(arranques, [])
})

test("la atenuación sola arranca con temperatura neutra y comparte el proceso con la luz", async () => {
  const aplicar = preparar()
  let consultasFallidas = 0
  sistema.responder = (argv) => {
    if (argv[2] === "temperature" && ++consultasFallidas === 1) return "socket sin abrir"
    return responder(argv)
  }
  await bombear(aplicar(null, 0.4))
  assert.deepEqual(arranques, [["hyprsunset", "-t", "6000", "-g", "40"]])
  assert.equal(consultasFallidas, 2)

  ejecutados.length = 0
  await aplicar(3200, 0.4)
  await aplicar(3200, 0.4)
  assert.deepEqual(ejecutados, [["hyprctl", "hyprsunset", "temperature", "3200"]])
  await aplicar(null, 1)
  assert.equal(salir, undefined)
  assert.equal(arranques.length, 1)
})

test("una respuesta de error invalida el ajuste y se puede reintentar sin relanzar", async (t) => {
  const aplicar = preparar()
  await aplicar(3000, 1)
  t.mock.method(console, "warn", () => {})
  sistema.responder = (argv) => argv[2] === "gamma" ? "Invalid gamma" : responder(argv)
  await aplicar(4000, 0.5)
  assert.deepEqual(valores, { temperature: 4000, gamma: 100 })

  sistema.responder = responder
  await aplicar(4000, 0.5)
  assert.deepEqual(valores, { temperature: 4000, gamma: 50 })
  assert.equal(arranques.length, 1)
})

test("ordena las solicitudes concurrentes y recupera el proceso si sale", async () => {
  const aplicar = preparar()
  const inicial = aplicar(3000, 0.4)
  const intermedia = aplicar(null, 1)
  const ultima = aplicar(4200, 0.6)
  await Promise.all([inicial, intermedia, ultima])
  assert.deepEqual(valores, { temperature: 4200, gamma: 60 })
  assert.equal(arranques.length, 1)
  assert.equal(ejecutados.filter(([programa]) => programa === "bash").length, 1)

  salir?.()
  await aplicar(4200, 0.6)
  assert.deepEqual(arranques.at(-1), ["hyprsunset", "-t", "4200", "-g", "60"])
  assert.equal(arranques.length, 2)
})
