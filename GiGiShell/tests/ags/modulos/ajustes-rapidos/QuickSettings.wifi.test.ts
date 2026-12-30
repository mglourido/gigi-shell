// Menú Wi-Fi de Ajustes rápidos: qué órdenes de `nmcli` lanza cada gesto, cómo llega la contraseña y
// qué ve el usuario cuando NetworkManager falla. Sin radio, sin D-Bus y sin procesos reales.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, porClase, prop, pulsar, textos } from "../../_gtk.ts"
import { Subprocess, SubprocessFlags, procesos } from "../../_procesos.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { ejecutados, sistema, turno } from "../../servicios/energia/_falsos.ts"

const [estadoWifi, ponerEstadoWifi] = createState({ conectada: false, ssid: "", intensidad: 0 })
const [estadoEthernet] = createState({ redHabilitada: true, dispositivos: 0, conectadas: [] as unknown[] })
const guardadas: string[] = []
const perfiles: Record<string, string[]> = {}

const PORTAL = 2
const senales = new Map<string, () => void>()
const wifi: any = {
  enabled: true,
  activeAccessPoint: null,
  puntos: [] as any[],
  get_access_points: () => [...wifi.puntos],
  connect: (s: string, fn: () => void) => { senales.set(s, fn) },
}
const red = { wifi, connectivity: 4, connect: () => 0 }

const ap = (ssid: string, extra: object = {}) =>
  ({ ssid, strength: 50, flags: 0, wpaFlags: 0, rsnFlags: 0, ...extra })
// Bits de NM80211ApSecurityFlags: PSK 0x100, 802.1X 0x200.
const WPA2 = { flags: 1, rsnFlags: 0x108 }
const EMPRESA = { flags: 1, rsnFlags: 0x208 }

let shell: any
let menu: any

async function preparar() {
  shell = await cargarTsx("ags/estado/shell.tsx")
  const modulo = await cargarTsx("ags/modulos/ajustes-rapidos/QuickSettings.tsx", {
    exportar: ["QsWifiMenu"],
    dobles: {
      "ags/estado/shell": shell,
      "ags/servicios/red/estadoWifi": {
        observarEstadoWifi: () => estadoWifi, refrescarEstadoWifi: () => {},
      },
      "ags/servicios/red/estadoEthernet": {
        observarEstadoEthernet: () => estadoEthernet, refrescarEstadoEthernet: () => {},
      },
      "ags/servicios/red/perfilesWifi": {
        ssidsGuardados: () => [...guardadas],
        perfilesEmpresarialesPara: (ssid: string) => perfiles[ssid] ?? [],
      },
      "gi://AstalNetwork": { default: { get_default: () => red, Connectivity: { PORTAL } } },
      "gi://Gio": { default: { Subprocess, SubprocessFlags } },
    },
  })
  menu = modulo.QsWifiMenu({ onBack() {} })
}
if (!sinAgs) await preparar()

const asentar = async () => { for (let i = 0; i < 6; i++) await turno() }

/** Fila de una red, buscada por su título. */
const fila = (ssid: string) => porClase(menu, "qs-wifi-item")
  .find((b) => arbol(b).some((n) => n.tipo === "QsRowLabel" && prop(n, "title") === ssid))

const redes = () => porClase(menu, "qs-wifi-item")
  .flatMap((b) => arbol(b).filter((n) => n.tipo === "QsRowLabel").map((n) => prop(n, "title")))

const formulario = () => porClase(menu, "password-prompt")[0]
const entradaClave = () => arbol(formulario()).find((n) => n.tipo.endsWith("Entry"))
const aviso = () => {
  const n = arbol(menu).find((x) => x.tipo === "label" && x.props.wrap && typeof x.props.visible === "function")
  return prop(n, "visible") ? prop(n, "label") : ""
}
const nmcli = () => ejecutados.filter((a) => a.join(" ").includes("nmcli"))
const conexiones = () => nmcli().filter((a) => a.includes("connect") || a.includes("up"))

/** Deja la vista abierta y limpia, con las redes dadas. */
async function abrir(...puntos: any[]) {
  shell.setQsView("main")
  await asentar()
  wifi.enabled = true
  wifi.puntos = puntos
  guardadas.length = 0
  procesos.vaciar()
  sistema.responder = () => ""
  shell.setQuickSettingsVisible(true)
  shell.setQsView("wifi")
  await asentar()
  ejecutados.length = 0
}

test("al entrar en la vista escanea, sondea la conectividad y respeta el margen entre escaneos", { skip: sinAgs }, async () => {
  wifi.puntos = [ap("Cafe")]
  shell.setQuickSettingsVisible(true)
  shell.setQsView("wifi")
  await asentar()
  assert.deepEqual(nmcli(), [
    ["nmcli", "device", "wifi", "rescan"], ["nmcli", "networking", "connectivity", "check"],
  ])
  shell.setQsView("main")
  shell.setQsView("wifi")
  await asentar()
  assert.equal(nmcli().filter((a) => a.includes("rescan")).length, 1)
})

test("lista las redes por intensidad, una por nombre y con el candado en las protegidas", { skip: sinAgs }, async () => {
  await abrir(ap("Floja", { strength: 10 }), ap("Fuerte", { strength: 90, ...WPA2 }),
    ap("Fuerte", { strength: 30, ...WPA2 }))
  assert.deepEqual(redes(), ["Fuerte", "Floja"])
  assert.ok(textos(fila("Fuerte")).includes("󰌾"))
  assert.ok(!textos(fila("Floja")).includes("󰌾"))
})

test("una red abierta se conecta con `nmcli device wifi connect`, sin pedir contraseña si falla", { skip: sinAgs }, async () => {
  await abrir(ap("Plaza"))
  sistema.responder = (a) => { if (a.includes("connect")) throw new Error("Secrets were required, but not provided"); return "" }
  pulsar(fila("Plaza"))
  await asentar()
  assert.deepEqual(conexiones(), [["timeout", "15", "nmcli", "device", "wifi", "connect", "Plaza"]])
  assert.equal(formulario(), undefined)
})

test("si nmcli pide el secreto aparece el formulario, y la clave va por stdin y no por argv", { skip: sinAgs }, async () => {
  await abrir(ap("Casa", WPA2))
  sistema.responder = (a) => { if (a.includes("connect")) throw new Error("Error: Secrets were required, but not provided."); return "" }
  pulsar(fila("Casa"))
  await asentar()
  assert.ok(textos(formulario()).includes("Contraseña para Casa"))

  entradaClave().props.onChanged({ text: "clave inventada" })
  let escrito = ""
  const nuevo = Subprocess.new
  Subprocess.new = (argv: string[]) => {
    const hijo: any = nuevo(argv)
    const comunicar = hijo.communicate_utf8_async
    hijo.communicate_utf8_async = (dato: unknown, c: unknown, cb: any) => { escrito = String(dato); comunicar(dato, c, cb) }
    return hijo
  }
  entradaClave().props.onActivate()
  Subprocess.new = nuevo
  assert.deepEqual(procesos.argv(), [["timeout", "20", "nmcli", "--ask", "device", "wifi", "connect", "Casa"]])
  assert.equal(escrito, "clave inventada\n")
  assert.equal(formulario(), undefined)

  procesos.ultimo().terminar({ ok: false, stderr: "Error: la clave no es válida" })
  await asentar()
  assert.ok(textos(formulario()).some((t) => t.startsWith("No se pudo conectar a Casa.")))
  assert.equal(entradaClave().props.text, "")
})

test("un fallo que no es por falta de secreto también ofrece la contraseña en redes con clave", { skip: sinAgs }, async () => {
  await abrir(ap("Casa", WPA2))
  sistema.responder = (a) => { if (a.includes("connect")) throw new Error("Error: Timeout expired"); return "" }
  pulsar(fila("Casa"))
  await asentar()
  assert.ok(textos(formulario()).includes("Contraseña para Casa"))
  shell.setQsView("main")
  await asentar()
  assert.equal(formulario(), undefined, "al salir de la vista se descarta el intento")
})

test("mientras hay una conexión en curso no se lanza otra", { skip: sinAgs }, async () => {
  await abrir(ap("Una"), ap("Otra"))
  let soltar!: () => void
  sistema.responder = (a) => a.includes("connect") ? new Promise<string>((r) => { soltar = () => r("") }) : ""
  pulsar(fila("Una"))
  pulsar(fila("Otra"))
  await asentar()
  assert.equal(conexiones().length, 1)
  soltar()
  await asentar()
  pulsar(fila("Otra"))
  await asentar()
  assert.equal(conexiones().length, 2)
  soltar()
  await asentar()
})

test("red empresarial: solo se activa un perfil ya guardado, y sin él se avisa", { skip: sinAgs }, async () => {
  await abrir(ap("Campus", EMPRESA))
  perfiles.Campus = ["uuid-inventado"]
  pulsar(fila("Campus"))
  await asentar()
  assert.deepEqual(conexiones(), [["timeout", "20", "nmcli", "connection", "up", "uuid", "uuid-inventado"]])
  assert.equal(aviso(), "")

  await abrir(ap("Campus", EMPRESA))
  perfiles.Campus = []
  pulsar(fila("Campus"))
  await asentar()
  assert.deepEqual(conexiones(), [])
  assert.match(aviso(), /^No hay un perfil empresarial configurado para Campus/)
  assert.equal(formulario(), undefined)

  await abrir(ap("Campus", EMPRESA))
  perfiles.Campus = ["a", "b"]
  pulsar(fila("Campus"))
  await asentar()
  assert.deepEqual(conexiones(), [])
  assert.match(aviso(), /^Hay varios perfiles empresariales para Campus/)
})

test("el interruptor enciende o apaga la radio según esté; apagada no hay lista", { skip: sinAgs }, async () => {
  await abrir(ap("Plaza"))
  const interruptor = arbol(menu).find((n) => n.tipo === "Interruptor")
  interruptor.props.alAlternar()
  assert.deepEqual(nmcli(), [["nmcli", "radio", "wifi", "off"]])
  ejecutados.length = 0
  wifi.enabled = false
  senales.get("notify::enabled")!()
  interruptor.props.alAlternar()
  assert.deepEqual(nmcli(), [["nmcli", "radio", "wifi", "on"]])
  assert.deepEqual(redes(), [])
})

test("en la red conectada solo el portal cautivo hace algo al pulsar", { skip: sinAgs }, async () => {
  ponerEstadoWifi({ conectada: true, ssid: "Hotel", intensidad: 70 })
  await abrir(ap("Hotel"))
  pulsar(fila("Hotel"))
  assert.deepEqual(ejecutados, [])
  red.connectivity = PORTAL
  pulsar(fila("Hotel"))
  assert.deepEqual(ejecutados, [["xdg-open", "http://nmcheck.gnome.org/check_network_status.txt"]])
  red.connectivity = 4
  ponerEstadoWifi({ conectada: false, ssid: "", intensidad: 0 })
})
