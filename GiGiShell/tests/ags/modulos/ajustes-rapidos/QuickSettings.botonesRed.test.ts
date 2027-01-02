// Los botones de los menús Wi-Fi y Bluetooth que no son las filas: editor de conexiones, gestor de
// Bluetooth, volver a buscar, confirmar o cancelar la contraseña, la ficha de una red y la lista de
// «otros dispositivos».
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, porClase, prop, pulsar, textos, universal, valor } from "../../_gtk.ts"
import { Subprocess, SubprocessFlags, procesos } from "../../_procesos.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { ejecutados, sistema, turno } from "../../servicios/energia/_falsos.ts"
import { desmontar } from "../_dobles.ts"

const [estadoWifi] = createState({ conectada: false, ssid: "", intensidad: 0 })
const [estadoEthernet] = createState({ redHabilitada: true, dispositivos: 0, conectadas: [] as unknown[] })
const wifi: any = {
  enabled: true, activeAccessPoint: null, puntos: [] as any[],
  get_access_points: () => [...wifi.puntos], connect: () => 0,
}
const ap = (ssid: string, extra: object = {}) => ({ ssid, strength: 50, flags: 0, wpaFlags: 0, rsnFlags: 0, ...extra })
const equipo = { alias: "", name: "", address: "AA:BB:CC:00:11:22", paired: false, connected: false, icon: "", connect: () => 0 }
const bt: any = { adapter: {}, isPowered: true, devices: [equipo], get_devices: () => [equipo], connect: () => 0 }

let entrada: unknown
const conEntrada = {
  new: (argv: string[]) => {
    const hijo: any = Subprocess.new(argv)
    const comunicar = hijo.communicate_utf8_async
    hijo.communicate_utf8_async = (dato: unknown, c: unknown, cb: any) => { entrada = dato; comunicar(dato, c, cb) }
    return hijo
  },
}

let shell: any, wifiMenu: any, btMenu: any
let volverWiFi = 0
if (!sinAgs) {
  const Gdk = Object.assign(universal("Gdk"), { keyval_to_unicode: (tecla: number) => tecla })
  // En todas las cargas: la primera que importa GTK lo fija para las demás.
  const gtk4 = { "ags/gtk4": { Gtk: universal("Gtk"), Gdk, Astal: universal("Astal") } }
  shell = await cargarTsx("ags/estado/shell.tsx", { dobles: gtk4 })
  const Interruptor = await cargarTsx("ags/componentes/Interruptor.tsx", { dobles: gtk4 })
  const dobles = {
    ...gtk4,
    "ags/modulos/ajustes-rapidos/componentes/QsMenuHeader": await cargarTsx("ags/modulos/ajustes-rapidos/componentes/QsMenuHeader.tsx", { dobles: gtk4 }),
    "ags/estado/shell": shell,
    "ags/componentes/Interruptor": Interruptor,
    "ags/servicios/red/estadoWifi": { observarEstadoWifi: () => estadoWifi, refrescarEstadoWifi: () => {} },
    "ags/servicios/red/estadoEthernet": { observarEstadoEthernet: () => estadoEthernet, refrescarEstadoEthernet: () => {} },
    "ags/servicios/red/perfilesWifi": { ssidsGuardados: () => [], perfilesEmpresarialesPara: () => [] },
    "gi://AstalNetwork": { default: { get_default: () => ({ wifi, connectivity: 4, connect: () => 0 }), Connectivity: { PORTAL: 2 } } },
    "gi://AstalBluetooth": { default: { get_default: () => bt } },
    "gi://Gio": { default: {
      Subprocess: conEntrada, SubprocessFlags, bus_get_sync: () => ({ signal_subscribe: () => 0, call: () => {} }),
      BusType: {}, DBusSignalFlags: {}, DBusCallFlags: {},
    } },
  }
  const QsWifiMenu = (await cargarTsx("ags/modulos/ajustes-rapidos/QsWifiMenu.tsx", { dobles })).default
  const modulo = await cargarTsx("ags/modulos/ajustes-rapidos/QuickSettings.tsx", { exportar: ["QsBluetoothMenu"], dobles })
  wifiMenu = QsWifiMenu({ onBack() { volverWiFi++ } })
  btMenu = modulo.QsBluetoothMenu({ onBack() {} })
}

const asentar = async () => { for (let i = 0; i < 6; i++) await turno() }
const ordenes = () => ejecutados.splice(0).map((a) => [a].flat().join(" "))
const conIcono = (raiz: any, icono: string) => porClase(raiz, "qs-icon-btn").find((b) => textos(b, false).includes(icono))!
const redes = () => porClase(wifiMenu, "qs-wifi-item")
  .flatMap((b) => arbol(b).filter((n) => n.tipo === "QsRowLabel").map((n) => prop(n, "title")))

test("Wi-Fi: editor, volver a buscar, buscador, ficha y formulario de contraseña", { skip: sinAgs }, async () => {
  wifi.puntos = [ap("Cafe", { flags: 1, rsnFlags: 0x108 }), ap("Libre")]
  shell.setQuickSettingsVisible(true)
  shell.setQsView("wifi")
  await asentar()
  ordenes()
  pulsar(conIcono(wifiMenu, "󰒓"))
  assert.deepEqual(ordenes(), ["nm-connection-editor"])
  // El escaneo de entrada deja el botón ocupado dos segundos.
  await new Promise((r) => setTimeout(r, 2100))
  ordenes()
  pulsar(conIcono(wifiMenu, "󰑐"))
  await asentar()
  assert.ok(ordenes().includes("nmcli device wifi rescan"), "vuelve a escanear sin esperar el margen")

  const buscador = arbol(wifiMenu).find((n) => n.llamadas?.some(([f, a]: [string, unknown[]]) => f === "set_placeholder_text" && a[0] === "Buscar redes"))
  assert.ok(buscador, "buscador")
  buscador.text = "  LIB  "
  buscador.senales.get("changed")[0]()
  await asentar()
  assert.deepEqual(redes(), ["Libre"])
  buscador.text = ""
  buscador.senales.get("changed")[0]()

  // Sin el foco en un campo de texto: con él, el buscador ya no toca las teclas por su cuenta.
  const sinFoco = { get_widget: () => ({ get_root: () => ({ get_focus: () => null }) }) }
  const teclear = () => arbol(wifiMenu).find((n) => n.tipo === "Gtk.EventControllerKey")
    .props.onKeyPressed(sinFoco, "x".codePointAt(0)!, 0, 0)
  assert.equal(teclear(), true)
  assert.equal(buscador.text, "x", "teclear en la vista filtra las redes")
  buscador.text = ""

  pulsar(conIcono(wifiMenu, "󰅁"))
  assert.equal(volverWiFi, 1, "la flecha de cabecera devuelve al menú anterior")

  const cafe = () => porClase(wifiMenu, "qs-wifi-item").find((b) => arbol(b).some((n) => n.tipo === "QsRowLabel" && prop(n, "title") === "Cafe"))!
  const derecho = arbol(cafe()).find((n) => n.tipo.endsWith("GestureClick") && n.props.button !== undefined)
  derecho.props.onPressed()
  assert.equal(shell.infoSsid.get(), "Cafe")
  derecho.props.onPressed()
  assert.equal(shell.infoSsid.get(), null)
  derecho.props.onPressed()
  arbol(wifiMenu).find((n) => n.tipo.endsWith("GestureClick") && n.props.button === undefined).props.onPressed()
  assert.equal(shell.infoSsid.get(), null, "pulsar fuera cierra la ficha")

  sistema.responder = (a) => { if (a.includes("connect") || a.includes("up")) throw new Error("Secrets were required, but not provided"); return "" }
  pulsar(cafe())
  await asentar()
  const formularios = () => porClase(wifiMenu, "password-prompt")
  assert.equal(formularios().length, 1, "pide la contraseña")
  assert.equal(teclear(), false)
  assert.equal(buscador.text, "", "la contraseña no cambia el filtro de redes")
  procesos.vaciar()
  pulsar(porClase(formularios()[0], "qs-icon-btn")[1])
  await asentar()
  assert.equal(formularios().length, 0, "cancelar cierra el formulario")
  assert.equal(procesos.hijos.length, 0, "sin intentar conectar")

  pulsar(cafe())
  await asentar()
  procesos.vaciar()
  const campo = arbol(formularios()[0]).find((n) => n.tipo.endsWith("Entry"))
  const aceptar = () => pulsar(porClase(formularios()[0], "qs-icon-btn")[0])
  aceptar()
  assert.equal(procesos.hijos.length, 0, "vacía no se envía")
  campo.props.onChanged({ text: "clave-inventada" })
  aceptar()
  assert.deepEqual(procesos.ultimo().argv, ["timeout", "20", "nmcli", "--ask", "device", "wifi", "connect", "Cafe"])
  assert.equal(entrada, "clave-inventada\n", "la contraseña va por stdin, no en la orden")
  procesos.ultimo().terminar({ ok: false, stderr: "mala" })
  await asentar()
  assert.equal(formularios().length, 1, "si falla vuelve a pedirla")
  assert.ok(textos(formularios()[0]).some((t) => t.startsWith("No se pudo conectar a Cafe")))
  pulsar(porClase(formularios()[0], "qs-icon-btn")[1])
  sistema.responder = () => ""
  shell.setQsView("main")
})

test("Bluetooth: gestor, encendido y «otros dispositivos»", { skip: sinAgs }, async () => {
  shell.setQsView("bluetooth")
  await asentar()
  ordenes()
  pulsar(conIcono(btMenu, "󰒓"))
  assert.deepEqual(ordenes(), ["blueman-manager"])
  sistema.responder = (a) => { if (a[0] === "bluetoothctl") bt.isPowered = a[2] === "on"; return "" }
  pulsar(porClase(btMenu, "qs-header-toggle")[0])
  await asentar()
  assert.ok(ordenes().includes("bluetoothctl power off"))
  const otros = porClase(btMenu, "qs-bt-otros")[0]
  const lista = () => otros.padre.hijos[1]
  const oculta = () => valor(lista().props.visible ?? lista().props.revealChild)
  const antes = oculta()
  pulsar(otros)
  assert.notEqual(oculta(), antes)
  sistema.responder = () => ""
  shell.setQuickSettingsVisible(false)
  desmontar()
})
