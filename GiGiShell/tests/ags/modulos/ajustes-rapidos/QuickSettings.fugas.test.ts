// Hay un Ajustes rápidos por monitor y se monta y desecha con él: nada de lo que se suscribe, conecta
// o programa puede sobrevivirle. Se monta el panel entero, con todos sus submenús.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, universal, widget } from "../../_gtk.ts"
import { cargarTsx, GLib, sinAgs } from "../../_tsx.ts"
import { deTipo, desmontar, emisor, sinRestos } from "../_dobles.ts"

const estado = <T>(inicial: T) => createState(inicial)[0]
const apagado = estado(false)
const redWifi = estado({ conectada: false, ssid: "", intensidad: 0, habilitada: true })
const redCable = estado({ redHabilitada: true, dispositivos: 0, conectadas: [] })

const notifd = emisor({ notifications: [], dontDisturb: false })
const hypr = emisor({ get_clients: () => [], get_focused_monitor: () => null })
const cliente = emisor({ get_primary_connection: () => null })
const wired = emisor({ state: 0 })
const wifi = emisor({ enabled: true, get_access_points: () => [], access_points: [] })
const red = emisor({ wifi, wired, client: cliente, primary: 0, connectivity: 4 })
const aparato = emisor({
  address: "AA:BB:CC:00:11:22", alias: "Aparato", name: "Aparato", paired: true, connected: false, icon: "", icon_name: "",
})
const bluetooth = emisor({ adapter: {}, isPowered: true, devices: [aparato], get_devices: () => [aparato] })
const salida = emisor({
  id: 1, isDefault: true, volume: 0.5, mute: false, description: "Salida", name: "", route: null, routes: [],
  get_pw_property: () => "alsa_output.prueba",
})
const audio = emisor({
  speakers: [salida], microphones: [salida], streams: [], recorders: [], defaultSpeaker: salida,
  defaultMicrophone: salida, get_speakers: () => [salida], get_microphones: () => [salida],
})

let m: any, shell: any
if (!sinAgs) {
  const hora = () => ({ format: () => "10:00", get_hour: () => 10 })
  GLib.DateTime = { new_now_local: hora, new_local: hora }
  GLib.get_user_name = () => "ana"
  GLib.get_host_name = () => "equipo"
  shell = await cargarTsx("ags/estado/shell.tsx")
  const Gdk = Object.assign(universal("Gdk"), { KEY_Escape: 65307 })
  const dobles: Record<string, any> = {
    "ags/gtk4": { Gtk: universal("Gtk"), Gdk, Astal: universal("Astal") },
    "ags/modulos/ajustes-rapidos/componentes/QsTile": { default: (props: any) => widget("QsTile", props) },
    "ags/estado/shell": shell,
    "gi://AstalNotifd": { default: { get_default: () => notifd } },
    "gi://AstalHyprland": { default: { get_default: () => hypr } },
    "gi://AstalNetwork": { default: { get_default: () => red, Primary: {}, Connectivity: {}, Internet: {}, DeviceState: {} } },
    "gi://AstalBluetooth": { default: { get_default: () => bluetooth } },
    "gi://AstalWp": { default: { get_default: () => ({ audio }) } },
    "gi://Gio": { default: { bus_get_sync: () => ({ signal_subscribe: () => 0, call: () => {} }), BusType: {}, DBusSignalFlags: {}, DBusCallFlags: {} } },
    "ags/servicios/red/estadoWifi": { observarEstadoWifi: () => redWifi, refrescarEstadoWifi: () => {} },
    "ags/servicios/red/estadoEthernet": { observarEstadoEthernet: () => redCable, refrescarEstadoEthernet: () => {} },
    "ags/servicios/energia/powerState": { forcePowerSave: apagado, setForcePowerSave: () => {}, powerSaveActive: apagado },
    "ags/servicios/energia/gamemode": { gamemodeAvailable: true, gamemodeActive: apagado, toggleGamemode: () => {} },
    "ags/servicios/sistema/reloj": { ticReloj: estado(0) },
    "ags/servicios/sistema/reanudacion": { alReanudar: () => {} },
    "ags/servicios/multimedia/mpris": {
      reproductoresMultimedia: estado([]), revisionMultimedia: estado(0), obtenerEstadoReproductor: () => null,
    },
    "ags/servicios/multimedia/dispositivoActual": { cambiosDispositivo: estado(null), describirDispositivo: () => null, pedirDispositivo: () => () => {} },
    "ags/servicios/spotify/vinculacion": { spotifyVinculado: estado(false) },
    "ags/servicios/pantalla/service": {
      monitors: estado([]), nightOn: apagado, saveDisplayConfig: () => {}, applyPatch: () => {},
      acquirePoll: () => {}, releasePoll: () => {}, setManualTemp: () => {}, toggleNightNow: () => {},
    },
    "ags/servicios/pantalla/brightness": { applyBrightness: () => {}, brightnessSupported: true },
    "ags/utilidades/deslizador": { conectarCambioDeslizador: () => {} },
    "ags/utilidades/inputRegion": { clipWindowInputToContent: () => () => {} },
  }
  // Las filas antes que el menú que las monta: así se cargan de verdad y no como huecos vacíos.
  for (const componente of ["QsAudioDeviceRow", "QsAudioStreamRow", "QsAudioMenu", "QsMedia", "QsBluetoothMenu", "QsDisplayMenu"]) {
    const ruta = `ags/modulos/ajustes-rapidos/${componente}`
    dobles[ruta] = await cargarTsx(`${ruta}.tsx`, { dobles })
  }
  dobles["ags/modulos/ajustes-rapidos/QsTiles"] = await cargarTsx(
    "ags/modulos/ajustes-rapidos/QsTiles.tsx", { dobles },
  )
  m = await cargarTsx("ags/modulos/ajustes-rapidos/QuickSettings.tsx", { dobles })
}

test("el panel de un monitor que se va no deja suscripciones, señales ni temporizadores", { skip: sinAgs }, () => {
  const monitor = { get_connector: () => "PANT-1", get_geometry: () => ({ x: 0, y: 0, width: 1920, height: 1080 }) }
  // Con el panel abierto en Bluetooth: es cuando hay temporizadores armados y señales por aparato.
  sinRestos(() => {
    shell.setQuickSettingsVisible(false)
    shell.setQsView("main")
    m.default(monitor)
    shell.setQuickSettingsVisible(true)
    shell.setQsView("bluetooth")
  }, [notifd, hypr, cliente, wired, wifi, red, aparato, bluetooth, salida, audio])
})

test("cada mosaico abre su sección y Escape vuelve al menú principal", { skip: sinAgs }, () => {
  const monitor = { get_connector: () => "PANT-1", get_geometry: () => ({ x: 0, y: 0, width: 1920, height: 1080 }) }
  shell.setQuickSettingsVisible(false)
  shell.setQsView("main")
  const panel = m.default(monitor)
  const teclas = deTipo(panel, "Gtk.EventControllerKey")[0]
  const mosaicos = deTipo(panel, "QsTile")
  const secciones = ["wifi", "audio", "display", "bluetooth", "mic", "camara"]
  assert.equal(mosaicos.length, secciones.length)

  mosaicos.forEach((mosaico, i) => {
    mosaico.props.onToggle()
    assert.equal(shell.qsView.get(), secciones[i])
    assert.equal(teclas.props.onKeyPressed(teclas, 65307), true)
    assert.equal(shell.qsView.get(), "main")
  })
  desmontar()
  shell.setQuickSettingsVisible(false)
})
