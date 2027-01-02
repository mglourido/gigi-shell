import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../energia/_falsos.ts"

const llamadas: string[][] = []
let ejecutar: (argv: string[]) => Promise<string> = async () => ""
simular({
  "ags/process": {
    execAsync: (argv: string[]) => { llamadas.push(argv); return ejecutar(argv) },
  },
  "../../utilidades/prioridadNormal": { prioridadNormal: (argv: string[]) => argv },
})

const { abrirVistaPrevia, cerrarVistaPrevia, CLASE_VISTA_PREVIA } =
  await import("../../../../ags/servicios/camara/vistaPrevia.ts")

beforeEach(() => {
  llamadas.length = 0
  ejecutar = async () => ""
})

test("la vista previa conserva la regla Wayland y sus opciones de baja latencia", () => {
  abrirVistaPrevia({ nodo: "/dev/video con espacios" } as any)
  assert.deepEqual(llamadas, [[
    "mpv",
    `--x11-name=${CLASE_VISTA_PREVIA}`,
    `--wayland-app-id=${CLASE_VISTA_PREVIA}`,
    "--title=Cámara — vista previa",
    "--profile=low-latency",
    "--untimed",
    "--no-osc",
    "--no-input-default-bindings",
    "--no-audio",
    "av://v4l2:/dev/video con espacios",
  ]])
})

test("cerrar solo busca la clase de ventana de vista previa", () => {
  cerrarVistaPrevia()
  assert.deepEqual(llamadas, [["pkill", "-f", CLASE_VISTA_PREVIA]])
})

test("un fallo de mpv se informa y un fallo al cerrar se ignora", async () => {
  const errores: unknown[][] = []
  const errorOriginal = console.error
  console.error = (...args: unknown[]) => errores.push(args)
  ejecutar = async () => { throw new Error("mpv ausente") }
  try {
    abrirVistaPrevia({ nodo: "/dev/video0" } as any)
    await Promise.resolve()
    assert.equal(errores.length, 1)
    assert.equal(errores[0][0], "[camara] vista previa:")
    cerrarVistaPrevia()
    await Promise.resolve()
    assert.equal(errores.length, 1)
  } finally {
    console.error = errorOriginal
  }
})
