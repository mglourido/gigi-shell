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
  // La cola espera a cada orden: todas llevan límite. Se quita aquí para no repetirlo en cada caso.
  "ags/process": { execAsync: (argv: string[]) => {
    assert.equal(argv[0], "timeout", `sin límite de tiempo: ${argv.join(" ")}`)
    return execAsync(argv.slice(2))
  } },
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

test("elegir micrófono mueve las capturas de micrófono, no las del audio del sistema, y pasa el nombre del nodo como argumento", async () => {
  const nodo = '-n "Micrófono USB"'
  ejecutados.length = 0
  const captura = (index: number, source: number, properties = {}) => ({ index, source, properties })
  sistema.responder = (a) => a[3] === "list" ? JSON.stringify([
    captura(7, 50), captura(8, 51, { "stream.capture.sink": "true" }), captura(9, 4294967295), captura(11, 52),
  ]) : ""
  try {
    await seleccionarDispositivoAudio(aparato(60, nodo), "mic")
    assert.deepEqual(ejecutados, [
      ["wpctl", "set-default", "60"],
      ["pactl", "-f", "json", "list", "source-outputs"],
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

test("un alta que no sirve no interrumpe la elección manual en marcha", async () => {
  for (const [alta, descripcion] of [
    [aparato(64, "alsa_output.pci.hdmi-stereo"), "salida digital"],
    [aparato(65, "alsa_output.pci.analog", { route: { available: DISPONIBLE_NO } }), "salida muerta"],
  ] as const) {
    let completarMovimiento!: (texto: string) => void
    const pendiente = new Promise<string>((resolver) => { completarMovimiento = resolver })
    sistema.responder = (a) => a[1] === "list" ? "7\tx\n11\ty\n" : a[3] === "7" ? pendiente : ""
    try {
      const manual = seleccionarDispositivoAudio(aparato(63, "elegida"), "speaker")
      await asentar()
      await llega("speaker-added", alta)
      completarMovimiento("")
      await manual
      assert.deepEqual(ejecutados, [["pactl", "--", "move-sink-input", "11", "elegida"]], descripcion)
    } finally { sistema.responder = () => "" }
  }
})

test("un HDMI o una salida muerta detrás de los cascos no los descarta", async () => {
  await llega("speaker-added", aparato(66, "alsa_output.usb-cascos"), aparato(67, "alsa_output.pci.hdmi-stereo"),
    aparato(68, "alsa_output.pci.analog", { route: { available: DISPONIBLE_NO } }))
  assert.deepEqual(fijados(), ["66"])
})

test("un clic posterior al alta gana aunque el nombre del alta tarde en llegar", async () => {
  let responderNombre!: (texto: string) => void
  const nombre = new Promise<string>((resolver) => { responderNombre = resolver })
  sistema.responder = (a) => a[1] === "inspect" ? nombre : ""
  try {
    await llega("speaker-added", aparato(69, ""))
    await seleccionarDispositivoAudio(aparato(59, "elegida"), "speaker")
    responderNombre('node.name = "alsa_output.usb-cascos"')
    await asentar()
    assert.deepEqual(fijados(), ["59"])
  } finally { sistema.responder = () => "" }
})

const usb = "alsa_output.usb-cascos"
const sustituirSalidas = (...salidas: ReturnType<typeof aparato>[]) => {
  altavoces.splice(0, altavoces.length, ...salidas)
  audio.defaultSpeaker = salidas[0] ?? null
}

test("al despertar recupera la misma salida USB aunque vuelva más tarde con otro id", async () => {
  sustituirSalidas(aparato(70, usb), aparato(69, "alsa_output.pci.interna"), aparato(68, "alsa_output.usb-otro"))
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
  sustituirSalidas(aparato(80, usb), aparato(79, "alsa_output.pci.interna"))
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
  sustituirSalidas(aparato(90, usb), aparato(89, "alsa_output.pci.interna"))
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
    assert.deepEqual(ejecutados.filter(a => a[0] !== "pw-metadata"), [["pactl", "get-default-sink"]])
  } finally { sistema.responder = () => "" }
})

test("si se recrea durante la consulta, espera al nuevo id antes de seleccionar", async () => {
  sustituirSalidas(aparato(110, usb), aparato(109, "alsa_output.pci.interna"))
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

const interna = "alsa_output.pci.interna"
/** PipeWire de mentira: `real` es la salida en uso y `preferida`, la elegida de forma persistente. */
function pipewire(real: string, preferida = real) {
  const estado = { real, preferida }
  sistema.responder = a => {
    if (a[1] === "get-default-sink") return estado.real
    if (a[0] === "pw-metadata") return `update: id:0 key:'k' value:'{"name":"${estado.preferida}"}' type:'Spa:String:JSON'`
    if (a[1] === "set-default") {
      estado.real = estado.preferida = altavoces.find(ep => String(ep.id) === a[2])!.get_pw_property()
    }
    if (a[3] === "sinks") return `4\t${interna}\talsa\n`
    if (a[3] === "sink-inputs") return "7\t4\t1\n"
    return ""
  }
  return estado
}
const movidos = () => ejecutados.filter(a => a[2] === "move-sink-input").map(a => a[4])
async function trasSuspender(antes: ReturnType<typeof aparato>[], cuerpo: () => Promise<void>) {
  sustituirSalidas(...antes)
  suspender(true)
  ejecutados.length = 0
  try { await cuerpo() } finally {
    await avanzar(15_000)
    sistema.responder = () => ""
  }
}

test("sigue protegiendo si el nodo viejo aún no se había retirado en la primera lectura", () =>
  trasSuspender([aparato(120, usb), aparato(121, interna)], async () => {
    const pw = pipewire(usb)
    suspender(false)
    await avanzar(2600)
    pw.real = interna
    const recreada = aparato(122, interna)
    sustituirSalidas(recreada)
    await llega("speaker-added", recreada)
    assert.deepEqual(fijados(), [], "una tarjeta que ya existía no roba la salida")
    const vuelta = aparato(123, usb)
    altavoces.push(vuelta)
    await llega("speaker-added", vuelta)
    await avanzar(6000)
    assert.deepEqual(fijados(), ["123"])
    assert.deepEqual(movidos(), [usb], "los flujos se mueven una sola vez")
  }))

test("lo conectado durante la suspensión gana a la salida de antes y queda protegido", () =>
  trasSuspender([aparato(130, usb), aparato(131, interna)], async () => {
    const pw = pipewire(interna, usb)
    const nueva = aparato(132, "alsa_output.usb-nuevos")
    sustituirSalidas(aparato(133, interna), aparato(134, usb), nueva)
    suspender(false)
    await avanzar(400)
    await llega("speaker-added", altavoces[0], nueva, altavoces[1])
    await avanzar(1500)
    assert.deepEqual(fijados(), ["132"])
    assert.deepEqual(movidos(), [], "como al enchufarla en caliente")
    await llega("speaker-added", aparato(135, interna))
    assert.deepEqual(fijados(), [], "la tarjeta interna, recreada después, no la pisa")
    assert.equal(pw.preferida, "alsa_output.usb-nuevos")
  }))

test("una salida digital o muerta que aparece al despertar no cuenta como nueva", () =>
  trasSuspender([aparato(140, usb)], async () => {
    pipewire(interna, usb)
    sustituirSalidas(aparato(141, "alsa_output.pci.hdmi-stereo"),
      aparato(142, "alsa_output.pci.analog", { route: { available: DISPONIBLE_NO } }), aparato(143, usb))
    suspender(false)
    await llega("speaker-added", ...altavoces)
    await avanzar(1000)
    assert.deepEqual(fijados(), ["143"])
  }))

test("si la salida recreada ya es la predeterminada real, no la graba como preferencia", () =>
  trasSuspender([aparato(150, "alsa_output.pci.hdmi-stereo")], async () => {
    pipewire("alsa_output.pci.hdmi-stereo", "")
    sustituirSalidas(aparato(151, "alsa_output.pci.hdmi-stereo"))
    suspender(false)
    await avanzar(12_000)
    assert.deepEqual(fijados(), [])
    assert.equal(ejecutados.filter(a => a[1] === "get-default-sink").length, 1, "sin sondear procesos")
  }))

test("una elección hecha fuera del shell durante la ventana se respeta", () =>
  trasSuspender([aparato(160, usb), aparato(161, interna)], async () => {
    const pw = pipewire(usb)
    suspender(false)
    await avanzar(1000)
    pw.real = pw.preferida = interna
    await avanzar(1000)
    sustituirSalidas(altavoces[1], aparato(162, usb))
    await avanzar(8000)
    assert.deepEqual(fijados(), [])
  }))

test("la salida elegida a mano tampoco la pisa una tarjeta que se recrea después", () =>
  trasSuspender([aparato(170, usb), aparato(171, interna)], async () => {
    pipewire(usb)
    suspender(false)
    await avanzar(1000)
    await seleccionarDispositivoAudio(altavoces[1], "speaker")
    await llega("speaker-added", aparato(172, usb))
    await avanzar(8000)
    assert.deepEqual(fijados(), [])
  }))
