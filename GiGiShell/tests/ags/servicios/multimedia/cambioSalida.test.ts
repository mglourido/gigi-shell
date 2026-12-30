// «Al conectar un aparato de audio pasa a ser el predeterminado». Los dos
// fallos que dejaban el sonido en una pantalla sin altavoces: la ráfaga de enumeración del arranque y
// el nodo HDMI que se recrea al reconfigurar monitores.
import assert from "node:assert/strict"
import test from "node:test"
import { GLib } from "../../_tsx.ts"
import { ejecutados, execAsync, simular, sistema } from "../../servicios/energia/_falsos.ts"
import { asentar, avanzar, ponerReloj } from "../../_reloj.ts"

const senales = new Map<string, (audio: unknown, ep: unknown) => void>()
const altavoces: object[] = []
const audio = {
  defaultSpeaker: null,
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
  altavoces.push({})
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
