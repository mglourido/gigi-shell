// Los botones de Ajustes rápidos que no cubren los demás tests: cabecera (ahorro, modo juego,
// notificaciones y No molestar), pie, vista de Pantalla y controles del reproductor. Todo servicio con
// efecto es un doble.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, porClase, pulsar, textos, tiene, valor, widget } from "../../_gtk.ts"
import { cargarTsx, GLib, sinAgs } from "../../_tsx.ts"
import { ejecutados, relojes, vencer } from "../../servicios/energia/_falsos.ts"
import { anotado, desmontar, deTipo, espia } from "../_dobles.ts"
import { estado } from "../ajustes/_comunes.ts"

const reproductores = estado([] as any[])
const monitores = estado([] as any[])
const visible = estado(false)
const vista = estado("display")
const forzado = estado(false)
const luz = estado(false)
const temperatura = estado(3000)
const brillo = estado(0.5)
const juego = estado(false)
const spotifyVinculado = estado(false)
const notifd: any = { notifications: [], dontDisturb: false, connect: () => 0, disconnect: () => {} }

const deslizadores: ((v: number) => void)[] = []
const clientes: any[] = []
let m: any, montarReproductor: any, mosaicos: any, menuPantalla: any
if (!sinAgs) {
  const hora = () => ({ format: () => "10:00", get_hour: () => 10 })
  GLib.DateTime = { new_now_local: hora, new_local: hora }
  const dobles: Record<string, any> = {
    "ags/estado/shell": {
      quickSettingsVisible: visible, qsView: vista, setQsView: () => {}, closeAllPanels: espia("cerrarTodo"),
      alternarPanelNotificaciones: espia("panelNotificaciones"), openSettingsPanel: espia("ajustes"),
      brightness: brillo, infoSsid: estado(""), setInfoSsid: () => {},
    },
    "ags/servicios/red/estadoWifi": { observarEstadoWifi: () => estado({ conectada: false, ssid: "", intensidad: 0 }), refrescarEstadoWifi: () => {} },
    "ags/servicios/red/estadoEthernet": { observarEstadoEthernet: () => estado({ redHabilitada: true, dispositivos: 0, conectadas: [] }), refrescarEstadoEthernet: () => {} },
    "ags/servicios/energia/powerState": { forcePowerSave: forzado, setForcePowerSave: espia("ahorro"), powerSaveActive: forzado },
    "ags/servicios/energia/gamemode": { gamemodeAvailable: true, gamemodeActive: juego, toggleGamemode: espia("juego") },
    "ags/servicios/sistema/reloj": { ticReloj: estado(0) },
    "ags/servicios/sistema/reanudacion": { alReanudar: () => {} },
    "ags/servicios/multimedia/mpris": {
      reproductoresMultimedia: reproductores, revisionMultimedia: estado(0),
      obtenerEstadoReproductor: (p: any) => p ? {
        trackIdCrudo: p.trackid, esAnuncio: false, esSpotify: p.identity === "spotify",
        titulo: p.identity, artista: "x", reproduciendo: false,
      } : null,
    },
    "ags/servicios/aplicaciones/entradasEscritorio": { obtenerEntradaEscritorio: () => null, obtenerEntradaEscritorioPorCandidatos: () => null, observarCambiosAplicaciones: () => () => {} },
    "ags/servicios/multimedia/dispositivoActual": { cambiosDispositivo: estado(null), describirDispositivo: () => null, pedirDispositivo: () => () => {} },
    "ags/servicios/spotify/vinculacion": { spotifyVinculado },
    "ags/servicios/spotify/SpotifyService": { isLiked: async () => "unliked" },
    "ags/servicios/pantalla/service": {
      monitors: monitores, nightLightTemp: temperatura, nightOn: luz, saveDisplayConfig: espia("guardar"), applyPatch: espia("parche"),
      acquirePoll: espia("sondear"), releasePoll: espia("soltar"),
      setManualTemp: espia("temperatura"), toggleNightNow: espia("luz"),
    },
    "ags/servicios/pantalla/brightness": { applyBrightness: espia("brillo"), brightnessSupported: true },
    "ags/componentes/DisplaySelect": { DisplaySelect: (p: any) => widget("DisplaySelect", p) },
    "ags/utilidades/deslizador": { conectarCambioDeslizador: (_e: unknown, f: (v: number) => void) => { deslizadores.push(f) } },
    "ags/modulos/ajustes-rapidos/componentes/QsTile": { default: (p: any) => widget("QsTile", p) },
    "ags/componentes/InlineEditableValue": { InlineEditableValue: (p: any) => widget("Valor", p) },
    "gi://AstalNotifd": { default: { get_default: () => notifd } },
    "gi://AstalHyprland": { default: { get_default: () => ({ get_clients: () => clientes, get_focused_monitor: () => null, connect: () => 0 }) } },
    "gi://AstalNetwork": { default: { get_default: () => ({ wifi: null, wired: null, connect: () => 0, client: { connect: () => 0, get_primary_connection: () => null } }), Primary: {}, Connectivity: {}, Internet: {}, DeviceState: {} } },
    "gi://AstalBluetooth": { default: { get_default: () => ({ adapter: null, devices: [], get_devices: () => [], connect: () => 0 }) } },
    "gi://AstalWp": { default: { get_default: () => null } },
    "gi://Gio": { default: { bus_get_sync: () => ({ signal_subscribe: () => 0, call: () => {} }), BusType: {}, DBusSignalFlags: {}, DBusCallFlags: {} } },
  }
  dobles["ags/modulos/ajustes-rapidos/componentes/QsMenuHeader"] = await cargarTsx("ags/modulos/ajustes-rapidos/componentes/QsMenuHeader.tsx")
  dobles["ags/componentes/Interruptor"] = await cargarTsx("ags/componentes/Interruptor.tsx", { dobles })
  dobles["ags/modulos/ajustes-rapidos/componentes/LuzNocturnaQs"] = await cargarTsx(
    "ags/modulos/ajustes-rapidos/componentes/LuzNocturnaQs.tsx", { dobles },
  )
  mosaicos = await cargarTsx("ags/modulos/ajustes-rapidos/QsTiles.tsx", { dobles })
  dobles["ags/modulos/ajustes-rapidos/QsTiles"] = mosaicos
  menuPantalla = await cargarTsx("ags/modulos/ajustes-rapidos/QsDisplayMenu.tsx", { dobles })
  montarReproductor = (await cargarTsx("ags/modulos/ajustes-rapidos/QsMedia.tsx", { dobles })).default
  m = await cargarTsx("ags/modulos/ajustes-rapidos/QuickSettings.tsx", {
    exportar: ["QsHeader", "QsFooter"],
    dobles,
  })
}

const conIcono = (v: any, clase: string, icono: string) => {
  const [b] = porClase(v, clase).filter((x) => textos(x, false).includes(icono))
  assert.ok(b, icono)
  return b
}

test("cabecera: ahorro, modo juego, panel de notificaciones y No molestar", { skip: sinAgs }, () => {
  const v = m.QsHeader()
  anotado()
  const [ahorro, gm, notificaciones] = porClase(v, "nb-pill")
  pulsar(ahorro)
  assert.deepEqual(anotado(), [["ahorro", true]])
  pulsar(gm)
  assert.equal(anotado()[0][0], "juego")
  pulsar(notificaciones)
  assert.equal(anotado()[0][0], "panelNotificaciones")
  const silenciar = deTipo(notificaciones, "Gtk.GestureClick")[0]
  assert.equal(silenciar.props.button, 3)
  silenciar.props.onPressed()
  assert.equal(notifd.dontDisturb, true)
  silenciar.props.onPressed()
  assert.equal(notifd.dontDisturb, false)
  // Clic derecho en la hora: añade los segundos hasta cerrar el panel.
  const reloj = porClase(v, "qs-clock")[0]
  visible.poner(true)
  const antes = relojes.size
  deTipo(reloj, "Gtk.GestureClick")[0].props.onPressed()
  assert.equal(relojes.size, antes + 1, "con segundos corre un tic")
  visible.poner(false)
  desmontar()
})

test("pie: el engranaje abre Ajustes", { skip: sinAgs }, () => {
  GLib.get_user_name = () => "ana"
  GLib.get_host_name = () => "equipo"
  const v = m.QsFooter()
  anotado()
  pulsar(porClase(v, "qs-user-settings-btn")[0])
  assert.equal(anotado()[0][0], "ajustes")
  desmontar()
})

const pantalla = (name: string, extra = {}) => ({
  name, focused: false, disabled: false, width: 1920, height: 1080, refreshRate: 60, scale: 1, mirrorOf: "none",
  availableModes: ["1920x1080@60.00Hz", "1920x1080@120.00Hz", "1280x720@60.00Hz"], ...extra,
})

test("pantalla: elegir monitor, resolución, frecuencia, escala y duplicado parchean ese monitor", { skip: sinAgs }, () => {
  const a = pantalla("A", { focused: true }), b = pantalla("B")
  monitores.poner([a, b])
  visible.poner(true)
  const v = menuPantalla.default({ onBack: espia("volver") })
  anotado()
  pulsar(porClase(v, "qs-icon-btn")[0])
  assert.equal(anotado()[0][0], "volver")
  const elegir = (i: number, value: string) => deTipo(v, "DisplaySelect")[i].props.onSelect(value)
  elegir(0, "1280x720")
  elegir(1, "120.00")
  elegir(2, "1.5")
  elegir(3, "B")
  assert.deepEqual(anotado(), [
    ["parche", a, { mode: "1280x720@60.00Hz" }], ["parche", a, { mode: "1920x1080@120.00Hz" }],
    ["parche", a, { scale: 1.5 }], ["parche", a, { mirrorOf: "B" }],
  ])
  pulsar(porClase(v, "qs-display-monitor-pill")[1])
  elegir(2, "2")
  assert.deepEqual(anotado(), [["parche", b, { scale: 2 }]])
  desmontar()
  visible.poner(false)
})

test("pantalla: no se puede apagar el último monitor activo; uno apagado se enciende", { skip: sinAgs }, () => {
  const a = pantalla("A", { focused: true }), b = pantalla("B", { disabled: true })
  monitores.poner([a, b])
  const v = menuPantalla.default({ onBack: () => {} })
  anotado()
  const encendido = () => porClase(v, "qs-toggle")[0]
  pulsar(encendido())
  assert.deepEqual(anotado(), [], "el único activo no se apaga")
  pulsar(porClase(v, "qs-display-monitor-pill")[1])
  pulsar(encendido())
  assert.deepEqual(anotado(), [["parche", b, { enabled: true }]])
  desmontar()
})

test("pantalla: al quedar un solo monitor se van sus pastillas sin crear otras", { skip: sinAgs }, () => {
  const a = pantalla("A", { focused: true })
  monitores.poner([a, pantalla("B")])
  const v = menuPantalla.default({ onBack: () => {} })
  assert.equal(porClase(v, "qs-display-monitor-pill").length, 2)
  monitores.poner([a])
  assert.equal(porClase(v, "qs-display-monitor-pill").length, 0)
  desmontar()
})

test("pantalla: con un menú por monitor, cada uno pide y suelta el sondeo una sola vez", { skip: sinAgs }, () => {
  // Es compartido y se cuentan las peticiones: soltar de más paraba el de Ajustes > Pantalla, y pedir
  // de más lo dejaba corriendo con todo cerrado.
  let pedidos = 0
  const contar = () => { for (const [n] of anotado()) pedidos += n === "sondear" ? 1 : n === "soltar" ? -1 : 0; return pedidos }
  visible.poner(false)
  vista.poner("main")
  anotado()
  menuPantalla.default({ onBack: () => {} })
  menuPantalla.default({ onBack: () => {} })
  visible.poner(true)
  assert.equal(contar(), 0, "abierto en otra vista no suelta lo que no pidió")
  vista.poner("display")
  assert.equal(contar(), 2)
  visible.poner(false)
  vista.poner("main")
  assert.equal(contar(), 0)
  visible.poner(true)
  vista.poner("display")
  desmontar()
  assert.equal(contar(), 0, "un monitor que se va suelta el suyo")
  visible.poner(false)
})

test("pantalla: brillo, temperatura y luz nocturna; sondea solo con la vista a la vista", { skip: sinAgs }, () => {
  monitores.poner([pantalla("A")])
  visible.poner(false)
  anotado()
  const v = menuPantalla.default({ onBack: () => {} })
  visible.poner(true)
  assert.ok(anotado().some((a) => a[0] === "sondear"))
  visible.poner(false)
  const soltado = anotado().map((a) => a[0])
  assert.ok(soltado.length > 0 && soltado.every((n) => n === "soltar"), "oculto el panel, deja de sondear")
  const [moverBrillo, moverTemp] = deslizadores.slice(-2)
  moverBrillo(0.3)
  moverTemp(1)
  assert.deepEqual(anotado().map((a) => a.slice(0, 2)), [["brillo", 0.3], ["guardar"], ["temperatura", 6000]])
  const [valorBrillo, valorTemp] = deTipo(v, "Valor")
  valorBrillo.props.onCommit(80)
  assert.deepEqual(anotado().map((a) => a.slice(0, 2)), [["brillo", 0.8], ["guardar"]])
  valorTemp.props.onCommit(4000)
  assert.deepEqual(anotado(), [["temperatura", 4000]])

  const [bloqueLuz] = porClase(v, "qs-night-light-block")
  const [escalaTemp] = deTipo(bloqueLuz, "Gtk.Scale")
  temperatura.poner(6500)
  assert.equal(escalaTemp.adjustment.value, 1)
  assert.equal(valor(valorTemp.props.display), "6500K")
  assert.deepEqual(anotado(), [])

  pulsar(porClase(v, "qs-toggle").at(-1))
  assert.equal(anotado()[0][0], "luz")
  desmontar()
  temperatura.poner(3000)
  assert.equal(escalaTemp.adjustment.value, 1, "desmontar da de baja la sincronización")
})

test("reproductor: anterior, pausa, siguiente y cambio de reproductor", { skip: sinAgs }, () => {
  const reproductor = (nombre: string) => ({
    bus_name: `org.mpris.MediaPlayer2.${nombre}`, identity: nombre, entry: nombre, title: nombre, artist: "x",
    playback_status: 0, position: 0, length: 10, cover_art: "", art_url: "", trackid: "",
    play_pause: espia(`pausa-${nombre}`), get_meta: () => null, metadata: null,
  })
  reproductores.poner([
    reproductor("uno"), { ...reproductor("spotify"), trackid: `spotify:track:${"A".repeat(22)}` },
  ])
  ejecutados.length = 0
  relojes.clear()
  // El contenido va encima de la carátula con `add_overlay`, que el doble solo anota.
  const tarjeta = montarReproductor()
  assert.equal(valor(tarjeta.props.visible), true, "con reproductores la tarjeta se ve")
  const v = arbol(tarjeta).flatMap((n: any) => n?.llamadas?.filter(([f]: [string]) => f === "add_overlay") ?? [])
    .map(([, a]: [string, any[]]) => a[0]).find((c: any) => porClase(c, "qs-media-controls").length)
  assert.ok(v, "contenido del reproductor")
  const [corazon] = porClase(v, "qs-media-like")
  assert.equal(valor(corazon.props.visible), false)
  anotado()
  const playerctl = () => ejecutados.splice(0).filter((a) => a[0] === "playerctl")
  const botones = () => {
    pulsar(conIcono(v, "qs-media-btn", "󰒮"))
    const pausa = porClase(porClase(v, "qs-media-controls")[0], "qs-media-btn")[1]
    pulsar(pausa)
    pulsar(conIcono(v, "qs-media-btn", "󰒭"))
  }
  botones()
  assert.deepEqual(playerctl(), [["playerctl", "-p", "uno", "previous"], ["playerctl", "-p", "uno", "next"]])
  assert.deepEqual(anotado().map((a) => a[0]), ["pausa-uno"])
  const paso = (icono: string) => {
    pulsar(conIcono(v, "qs-media-btn", icono))
    for (let i = 0; i < 6; i++) vencer()
  }
  paso("󰅂")
  botones()
  assert.deepEqual(playerctl().map((a) => a[2]), ["spotify", "spotify"])
  assert.deepEqual(anotado().map((a) => a[0]), ["pausa-spotify"])
  assert.equal(valor(corazon.props.visible), false, "Spotify sin vincular usa los mismos controles")
  spotifyVinculado.poner(true)
  assert.equal(valor(corazon.props.visible), true)
  paso("󰅁")
  assert.equal(valor(corazon.props.visible), false, "el reproductor MPRIS general solo usa los controles comunes")
  botones()
  assert.deepEqual(playerctl().map((a) => a[2]), ["uno", "uno"])
  anotado()

  // La rueda sobre la tarjeta cambia de reproductor, y el clic derecho salta a su ventana.
  const [rueda] = deTipo(tarjeta, "Gtk.EventControllerScroll")
  assert.equal(rueda.props.onScroll(rueda, 0, 0), false)
  assert.equal(rueda.props.onScroll(rueda, 0, 1), true)
  for (let i = 0; i < 6; i++) vencer()
  botones()
  assert.deepEqual(playerctl().map((a) => a[2]), ["spotify", "spotify"])
  anotado()
  clientes.push({ address: "abc123", class: "spotify", initialClass: "spotify", title: "spotify", initialTitle: "spotify" })
  deTipo(tarjeta, "Gtk.GestureClick")[0].props.onReleased()
  assert.equal(anotado()[0]?.[0], "cerrarTodo")
  assert.ok(ejecutados.splice(0).some((a) => a[0] === "hyprctl" && a[2].includes("address:0xabc123")))
  desmontar()
  spotifyVinculado.poner(false)
})

test("mosaicos: cada uno abre su vista", { skip: sinAgs }, () => {
  const v = mosaicos.QsTiles(Object.fromEntries(["onWifiClick", "onAudioClick", "onDisplayClick", "onBluetoothClick", "onMicClick", "onCamaraClick"]
    .map((n) => [n, espia(n)])))
  anotado()
  const fichas = deTipo(v, "QsTile")
  for (const f of fichas) f.props.onToggle()
  assert.deepEqual(anotado().map((a) => a[0]).sort(),
    ["onAudioClick", "onBluetoothClick", "onCamaraClick", "onDisplayClick", "onMicClick", "onWifiClick"])
  desmontar()
})
