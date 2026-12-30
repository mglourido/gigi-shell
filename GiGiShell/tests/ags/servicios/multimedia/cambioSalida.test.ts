// «Al conectar un aparato de audio pasa a ser el predeterminado». Los dos
// fallos que dejaban el sonido en una pantalla sin altavoces: la ráfaga de enumeración del arranque y
// el nodo HDMI que se recrea al reconfigurar monitores.
import assert from "node:assert/strict"
import test from "node:test"
import { GLib } from "../../_tsx.ts"
import { ejecutados, execAsync, simular, sistema } from "../../servicios/energia/_falsos.ts"
import { asentar, avanzar, ponerReloj } from "../../_reloj.ts"

const senales = new Map<string, (audio: unknown, ep: unknown) => void>()
const altavoces: Array<ReturnType<typeof aparato>> = []
let prepararSuspension!: (...a: any[]) => void
const suspender = (durmiendo: boolean) => prepararSuspension(null, null, null, null, null, {
  deep_unpack: () => [durmiendo],
})
const audio = {
  defaultSpeaker: null as ReturnType<typeof aparato> | null,
  get_speakers: () => altavoces,
  connect: (s: string, fn: any) => { senales.set(s, fn) },
}

const DISPONIBLE_NO = 1
const aparato = (id: number, nodo: string, extra: object = {}) => ({
  id, route: null, routes: [], get_pw_property: () => nodo, ...extra,
})

ponerReloj()
simular({
  "ags/process": { execAsync },
  "gi://GLib": { default: GLib },
  "gi://Gio": { default: {
    BusType: {}, DBusSignalFlags: {},
    bus_get_sync: () => ({ signal_subscribe: (...a: any[]) => { prepararSuspension = a.at(-1) } }),
  } },
  "gi://AstalWp": { default: { get_default: () => ({ audio }) } },
})
const { iniciarCambioSalidaAudio, seleccionarDispositivoAudio } = await import("../../../../ags/servicios/multimedia/cambioSalida.ts")
iniciarCambioSalidaAudio()

const fijados = () => ejecutados.filter((a) => a[0] === "wpctl" && a[1] === "set-default").map((a) => a[2])
async function llega(senal: "speaker-added" | "microphone-added", ...eps: object[]) {
  ejecutados.length = 0
  for (const ep of eps) senales.get(senal)!(audio, ep)
  await avanzar(250)
}

test("lo que ya existía al arrancar no cambia la salida, ni aunque tarde en enumerarse", async () => {
  await llega("speaker-added", aparato(1, "alsa_output.usb-inventado"))
  assert.deepEqual(fijados(), [])
  // La ráfaga rearma la espera: sin endpoints listados se sigue esperando.
  await avanzar(5000)
  await llega("speaker-added", aparato(2, "alsa_output.usb-inventado"))
  assert.deepEqual(fijados(), [])
  altavoces.push(aparato(1, "alsa_output.usb-inventado"))
  await avanzar(2000)
})

test("enchufar unos cascos los deja por defecto", async () => {
  await llega("speaker-added", aparato(10, "alsa_output.usb-cascos"))
  assert.deepEqual(fijados(), ["10"])
})

test("una salida de pantalla nunca es destino, aunque el nombre haya que preguntárselo a wpctl", async () => {
  for (const nodo of ["alsa_output.pci.hdmi-stereo", "alsa_output.pci.iec958-stereo"]) {
    await llega("speaker-added", aparato(11, nodo))
    assert.deepEqual(fijados(), [], nodo)
  }
  sistema.responder = (a) => a[1] === "inspect" ? '  * node.name = "alsa_output.pci.HDMI-surround"\n' : ""
  await llega("speaker-added", aparato(12, ""))
  assert.deepEqual(ejecutados, [["wpctl", "inspect", "12"]])
  sistema.responder = () => ""
})

test("una ráfaga deja un solo `set-default`: el del último pedido", async () => {
  await llega("speaker-added", aparato(20, "alsa_output.usb-a"), aparato(21, "alsa_output.usb-b"))
  assert.deepEqual(fijados(), ["21"])
})

test("un puerto sin nada enchufado no roba la entrada", async () => {
  await llega("microphone-added", aparato(30, "alsa_input.pci.analog", { route: { available: DISPONIBLE_NO } }))
  assert.deepEqual(fijados(), [])
  await llega("microphone-added", aparato(31, "alsa_input.pci.analog", { routes: [{ available: DISPONIBLE_NO }] }))
  assert.deepEqual(fijados(), [])
  // Desconocido (USB, Bluetooth) no es «muerto», y en entradas no hay salidas de pantalla que filtrar.
  await llega("microphone-added", aparato(32, "alsa_input.usb-micro", { route: { available: 0 } }))
  assert.deepEqual(fijados(), ["32"])
  await asentar()
})

test("la captura usa los flujos de entrada y pasa el nombre del nodo como argumento", async () => {
  const nodo = '-n "Micrófono USB"'
  ejecutados.length = 0
  sistema.responder = (a) => a[1] === "list" ? "7\tx\ninválido\tx\n11\ty\n" : ""
  try {
    await seleccionarDispositivoAudio(aparato(60, nodo), "mic")
    assert.deepEqual(ejecutados, [
      ["wpctl", "set-default", "60"],
      ["pactl", "list", "short", "source-outputs"],
      ["pactl", "--", "move-source-output", "7", nodo],
      ["pactl", "--", "move-source-output", "11", nodo],
    ])
  } finally {
    sistema.responder = () => ""
  }
})

test("la selección más reciente prevalece aunque la anterior siga moviendo un flujo", async () => {
  ejecutados.length = 0
  let completarMovimiento!: (texto: string) => void
  const pendiente = new Promise<string>((resolver) => { completarMovimiento = resolver })
  sistema.responder = (a) => {
    if (a[1] === "list") return "7\tx\n11\ty\n"
    if (a[2] === "move-sink-input" && a[4] === "anterior") return pendiente
    return ""
  }
  try {
    const primera = seleccionarDispositivoAudio(aparato(61, "anterior"), "speaker")
    await asentar()
    const ultima = seleccionarDispositivoAudio(aparato(62, "actual"), "speaker")
    completarMovimiento("")
    await Promise.all([primera, ultima])
    assert.deepEqual(ejecutados, [
      ["wpctl", "set-default", "61"],
      ["pactl", "list", "short", "sink-inputs"],
      ["pactl", "--", "move-sink-input", "7", "anterior"],
      ["wpctl", "set-default", "62"],
      ["pactl", "list", "short", "sink-inputs"],
      ["pactl", "--", "move-sink-input", "7", "actual"],
      ["pactl", "--", "move-sink-input", "11", "actual"],
    ])
  } finally {
    sistema.responder = () => ""
  }
})

const usb = "alsa_output.usb-cascos"
const sustituirSalidas = (...salidas: ReturnType<typeof aparato>[]) => {
  altavoces.splice(0, altavoces.length, ...salidas)
  audio.defaultSpeaker = salidas[0] ?? null
}

test("al despertar recupera la misma salida USB aunque vuelva más tarde con otro id", async () => {
  sustituirSalidas(aparato(70, usb))
  suspender(true)
  const interna = aparato(71, "alsa_output.pci.interna")
  sustituirSalidas(interna)
  suspender(false)
  await llega("speaker-added", interna)
  await avanzar(1000)
  assert.deepEqual(fijados(), [])
  const recuperada = aparato(72, usb)
  altavoces.push(recuperada)
  sistema.responder = a => {
    if (a[1] === "get-default-sink") return interna.get_pw_property()
    if (a[3] === "sinks") return `4\t${interna.get_pw_property()}\talsa\n`
    if (a[3] === "sink-inputs") return "7\t4\t1\n8\t6\t1\n"
    return ""
  }
  try {
    await llega("speaker-added", recuperada)
    await avanzar(500)
    assert.deepEqual(fijados(), ["72"])
    assert.deepEqual(ejecutados.filter(a => a[2] === "move-sink-input"), [
      ["pactl", "--", "move-sink-input", "7", usb],
    ], "un flujo dirigido a otra salida se queda donde estaba")
    await llega("speaker-added", aparato(73, "alsa_output.usb-otro"))
    assert.deepEqual(fijados(), [], "la última alta de la ráfaga no pisa la restauración")
    await avanzar(2000)
  } finally { sistema.responder = () => "" }
})

test("si la salida no regresa, deja la alternativa del sistema y recupera el cambio automático", async () => {
  sustituirSalidas(aparato(80, usb))
  suspender(true)
  const interna = aparato(81, "alsa_output.pci.interna")
  sustituirSalidas(interna)
  suspender(false)
  await llega("speaker-added", interna)
  await avanzar(11_000)
  assert.deepEqual(fijados(), [])
  await llega("speaker-added", aparato(82, "alsa_output.usb-otro"))
  assert.deepEqual(fijados(), ["82"])
})

test("una elección manual cancela la restauración pendiente", async () => {
  sustituirSalidas(aparato(90, usb))
  suspender(true)
  const manual = aparato(91, "alsa_output.pci.interna")
  sustituirSalidas(manual)
  suspender(false)
  await avanzar(400)
  ejecutados.length = 0
  await seleccionarDispositivoAudio(manual, "speaker")
  altavoces.push(aparato(92, usb))
  await avanzar(11_000)
  assert.deepEqual(fijados(), ["91"])
})

test("si sigue el mismo nodo y es el predeterminado real, no mueve las aplicaciones", async () => {
  sustituirSalidas(aparato(100, usb))
  suspender(true)
  suspender(false)
  ejecutados.length = 0
  sistema.responder = a => a[1] === "get-default-sink" ? usb : ""
  try {
    await avanzar(2000)
    assert.deepEqual(ejecutados, [["pactl", "get-default-sink"]])
  } finally { sistema.responder = () => "" }
})

test("si se recrea durante la consulta, espera al nuevo id antes de seleccionar", async () => {
  sustituirSalidas(aparato(110, usb))
  suspender(true)
  const interna = aparato(111, "alsa_output.pci.interna")
  sustituirSalidas(interna, aparato(112, usb))
  suspender(false)
  ejecutados.length = 0
  let primeraConsulta = true
  sistema.responder = a => {
    if (a[1] !== "get-default-sink") return ""
    if (primeraConsulta) {
      primeraConsulta = false
      sustituirSalidas(interna, aparato(113, usb))
    }
    return interna.get_pw_property()
  }
  try {
    await avanzar(3500)
    assert.deepEqual(fijados(), ["113"])
  } finally { sistema.responder = () => "" }
})
