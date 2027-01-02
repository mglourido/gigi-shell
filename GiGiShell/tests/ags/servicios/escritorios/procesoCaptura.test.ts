// El cliente de captura conserva argv como argumentos y entrega los dos tubos del proceso.
import assert from "node:assert/strict"
import { test } from "node:test"
import { simular } from "../energia/_falsos.ts"

const entrada = { tipo: "stdin" }
const salida = { tipo: "stdout" }
const lanzamientos: Array<{ argv: string[]; flags: number }> = []
const detenidos: unknown[] = []
const proceso = {
  get_stdout_pipe: () => salida,
  get_stdin_pipe: () => entrada,
  force_exit: () => detenidos.push(proceso),
}
const flags = { STDIN_PIPE: 1, STDOUT_PIPE: 2, STDERR_SILENCE: 4 }
simular({
  "gi://GLib": { default: { get_home_dir: () => "/home/prueba" } },
  "gi://Gio": { default: {
    SubprocessFlags: flags,
    Subprocess: { new: (argv: string[], opts: number) => { lanzamientos.push({ argv, flags: opts }); return proceso } },
  } },
})

const { iniciarProcesoCapturaEscritorio } =
  await import("../../../../ags/servicios/escritorios/procesoCaptura.ts")

test("usa la ruta del ayudante y preserva los argumentos de ambos protocolos", () => {
  lanzamientos.length = 0
  detenidos.length = 0
  const argumentos = ["--sesiones", "--monitor", "DP-1;otro"]
  const captura = iniciarProcesoCapturaEscritorio(argumentos)

  assert.deepEqual(lanzamientos, [{
    argv: ["/home/prueba/.local/bin/gigishell-vista-escritorio", "--sesiones", "--monitor", "DP-1;otro"],
    flags: flags.STDIN_PIPE | flags.STDOUT_PIPE | flags.STDERR_SILENCE,
  }])
  assert.deepEqual(argumentos, ["--sesiones", "--monitor", "DP-1;otro"], "no modifica el array del llamador")
  assert.equal(captura.salida, salida)
  assert.equal(captura.entrada, entrada)
  captura.detener()
  assert.deepEqual(detenidos, [proceso])
})
