import app from "ags/gtk4/app"
import { Astal, Gtk, Gdk } from "ags/gtk4"
import { createState, createBinding, For, With, createComputed, onCleanup } from "ags"
import { execAsync } from "ags/process"
import GLib from "gi://GLib"
import { bytesPorSegundo, formatearVelocidad, sumarBytesInterfaces } from "../../servicios/red/velocidadRed"
import { puntosAccesoVisibles, tipoSeguridad } from "./listaWifi"
import FichaWifiQs from "./componentes/FichaWifiQs"
import BarrasSenalWifi from "./componentes/BarrasSenalWifi"
import { ssidsGuardados, perfilesConSeguridadPara } from "../../servicios/red/perfilesWifi"
import { iniciarPreparacion, trasPreparacion } from "../../estado/relevoPaneles"
import ProfileAvatar from "../ajustes/ProfileAvatar"
import Interruptor from "../../componentes/Interruptor"
import TextoCentradoPorTinta from "../../componentes/TextoCentradoPorTinta"
import {
  barTopMargin,
  clasesFondoShell,
  formatClock,
  timeFormat,
  relojQsSegundos,
} from "../ajustes/preferences"
import { msHastaSiguienteTickAscendente } from "../calendario/reloj/tiempos.ts"
import { porcentajeMic } from "../../servicios/multimedia/volumenMicrofono"
import AstalWp from "gi://AstalWp"
import AstalNetwork from "gi://AstalNetwork"
import AstalBluetooth from "gi://AstalBluetooth"
import AstalNotifd from "gi://AstalNotifd"
import AstalHyprland from "gi://AstalHyprland"
import { ticReloj } from "../../servicios/sistema/reloj"
import Gio from "gi://Gio"
import Pango from "gi://Pango"
import {
  quickSettingsVisible,
  closeAllPanels,
  alternarPanelNotificaciones,
  nightLightTemp,
  qsView,
  setQsView,
  infoSsid,
  setInfoSsid,
  openSettingsPanel,
  brightness,
} from "../../estado/shell"
import { obtenerMovimientoQuickSettings } from "../../estado/movimientoQuickSettings"
import { applyBrightness, brightnessSupported } from "../../servicios/pantalla/brightness"
import { gamemodeAvailable, gamemodeActive, toggleGamemode } from "../../servicios/energia/gamemode"
import { forcePowerSave, setForcePowerSave } from "../../servicios/energia/powerState"
import { GLIFO_JUEGO as GAME_GLYPH } from "../../servicios/juegos/iconos"
import { clipWindowInputToContent } from "../../utilidades/inputRegion"
import {
  matchScalePreset,
  resolutionOptions,
  refreshOptions,
  SCALE_PRESETS,
} from "../../servicios/pantalla/modes"
import {
  monitors,
  saveDisplayConfig,
  applyPatch,
  acquirePoll,
  releasePoll,
  setManualTemp,
  nightOn,
  toggleNightNow,
} from "../../servicios/pantalla/service"
import { DisplaySelect } from "../../servicios/pantalla/controls"
import { InlineEditableValue } from "../../componentes/InlineEditableValue"
import { getBluetoothTileInfo } from "../../servicios/bluetooth/tileState"
import {
  escaneandoBt,
  pedirDescubrimiento,
  rearmarDescubrimiento,
  reiniciarDescubrimiento,
  soltarDescubrimiento,
  volcandoCacheBt,
} from "../../servicios/bluetooth/descubrimiento"
import { camaras, hayCamara } from "../../servicios/camara/dispositivos"
import { estadoCamara } from "../../servicios/camara/persistencia"
import { usoCamara } from "../../servicios/camara/uso"
import {
  alternarBloqueo,
  bloqueoDisponible,
  bloqueoOcupado,
  camaraBloqueada,
} from "../../servicios/camara/bloqueo"
import { resumenTileCamara } from "./camaraQsDatos"
import { crearCicloVida } from "../../utilidades/cicloVida"
import { observarEstadoWifi, refrescarEstadoWifi } from "../../servicios/red/estadoWifi"
import QsTile from "./componentes/QsTile"
import TextoAcotadoQs from "./componentes/TextoAcotadoQs"
import ContenedorAnchoQs from "./componentes/ContenedorAnchoQs"
import QsRowLabel from "./componentes/QsRowLabel"
import conMarcaEnPista from "./componentes/conMarcaEnPista"
import { DIM_FLOOR } from "../../servicios/pantalla/atenuacion"
import ModosPantallaQs from "./componentes/ModosPantallaQs"
import ListaDesplazableQs from "./componentes/ListaDesplazableQs"
import AvisoListaQs from "./componentes/AvisoListaQs"
import FilaEthernetQs from "./componentes/FilaEthernetQs"
import { observarEstadoEthernet, refrescarEstadoEthernet, type EstadoEthernet } from "../../servicios/red/estadoEthernet"
import { fijarEnergiaBluetooth } from "../../servicios/bluetooth/restauracion"
import QsCamaraMenu from "./QsCamaraMenu"
import QsMenuHeader from "./componentes/QsMenuHeader"
import { makeScale } from "./componentes/escala"
import QsAudioMenu from "./QsAudioMenu"
import QsMedia from "./QsMedia"

function focusSearchAndType(entry: Gtk.Entry, char: string) {
  entry.text = entry.text + char
  entry.set_position(-1)
  entry.grab_focus()
}

function isTextInputWidget(widget: Gtk.Widget | null) {
  if (!widget) return false
  const editable = widget as any
  return widget instanceof Gtk.Entry
    || (typeof editable.get_text === "function" && typeof editable.set_text === "function")
}

function handleSearchSectionKey(controller: Gtk.EventControllerKey, entry: Gtk.Entry, keyval: number, state: Gdk.ModifierType) {
  const widget = controller.get_widget()
  const root = widget?.get_root() as any
  const focus = root?.get_focus?.() as Gtk.Widget | null
  if (isTextInputWidget(focus)) return false

  const s = state as unknown as number
  const CTRL = 4, ALT = 8, SUPER = 0x4000000
  if ((s & CTRL) || (s & ALT) || (s & SUPER)) return false

  if (keyval === Gdk.KEY_BackSpace) {
    entry.text = entry.text.slice(0, -1)
    entry.set_position(-1)
    entry.grab_focus()
    return true
  }

  const cp = Gdk.keyval_to_unicode(keyval)
  if (cp < 0x20) return false

  focusSearchAndType(entry, String.fromCodePoint(cp))
  return true
}

// ── Utilities ──────────────────────────────────────────────────────────────────

// GLib puede devolver nombres en inglés aunque la sesión esté configurada en español.
const formatoFecha = new Intl.DateTimeFormat("es-ES", {
  weekday: "long", day: "numeric", month: "long",
})
function obtenerFecha() { return formatoFecha.format(new Date()) }
// ── Section 1: Header ─────────────────────────────────────────────────────────

// Una hora de dos cifras en las tres posiciones: la más ancha en 12 h (sin ceros a la izquierda,
// «9:09:09» mide menos que «12:58:58»). Con ella se reserva el ancho del reloj de la cabecera.
const HORA_MAS_ANCHA = GLib.DateTime.new_local(2000, 1, 1, 12, 58, 58)

function QsHeader() {
  const notifd = AstalNotifd.get_default()
  // `null` = el reloj sigue el ajuste de Ajustes; booleano = lo ha invertido el clic derecho sobre
  // el reloj, y solo vale mientras el panel está abierto (ver `sincronizarReloj`).
  const [segundosForzados, setSegundosForzados] = createState<boolean | null>(null)
  // La lógica lee los estados directamente (`.get()`): un derivado de gnim se invalida en el mismo
  // recorrido de suscriptores que las suscripciones de abajo, y a una que corra antes le daría la caché
  // vieja. El derivado solo alimenta el tooltip.
  const segundosActivos = () => segundosForzados.get() ?? relojQsSegundos.get()
  const [time, setTime] = createState(formatClock(undefined, undefined, segundosActivos()))
  const [date, setDate] = createState(obtenerFecha())
  const notifs = createBinding(notifd, "notifications")
  const dnd = createBinding(notifd, "dontDisturb")

  // Reloj alineado al minuto y COMPARTIDO con el de la barra
  // (`servicios/sistema/reloj.ts`): sin segundos, el `setInterval` de 1 s de
  // antes recalculaba la misma cadena 59 de cada 60 veces (y por monitor).
  // `ticReloj` ya es un único temporizador de sesión, armado exacto al
  // siguiente cambio de minuto — sin segundos solo hace falta suscribirse.
  //
  // CON segundos sí hay un temporizador propio, de 1 s alineado al segundo de
  // pared, y **solo existe mientras el panel está abierto**: cerrado, el
  // panel no se ve y el siguiente tic del minuto basta. Al cerrarse además se
  // suelta la inversión del clic derecho y el reloj vuelve a lo fijado en Ajustes.
  let tickSegundos: number | null = null
  const pararTickSegundos = () => {
    if (tickSegundos === null) return
    GLib.source_remove(tickSegundos)
    tickSegundos = null
  }
  const sincronizarReloj = () => {
    pararTickSegundos()
    setTime(formatClock(undefined, timeFormat.get(), segundosActivos()))
    if (!quickSettingsVisible.get() || !segundosActivos()) return
    // Se realinea contra `Date.now()` en cada vuelta: con `SOURCE_CONTINUE` el retraso se acumula.
    tickSegundos = GLib.timeout_add(GLib.PRIORITY_DEFAULT, msHastaSiguienteTickAscendente(Date.now(), 1000), () => {
      tickSegundos = null
      sincronizarReloj()
      return GLib.SOURCE_REMOVE
    })
  }
  onCleanup(ticReloj.subscribe(() => {
    sincronizarReloj()
    setDate(obtenerFecha())
  }))
  onCleanup(quickSettingsVisible.subscribe(() => {
    if (!quickSettingsVisible.get()) setSegundosForzados(null)
    sincronizarReloj()
  }))
  onCleanup(segundosForzados.subscribe(sincronizarReloj))
  onCleanup(relojQsSegundos.subscribe(sincronizarReloj))
  onCleanup(timeFormat.subscribe(sincronizarReloj))
  onCleanup(pararTickSegundos)

  return (
    <box cssClasses={["qs-header"]} spacing={0}>
      <box orientation={Gtk.Orientation.VERTICAL} valign={Gtk.Align.CENTER} hexpand>
        {/* Clic DERECHO: añade o quita los segundos hasta que el panel se cierre. Sin tooltip ni
            cambio de color, por decisión del usuario: la hora no avisa de que la inversión está
            puesta. */}
        {/* El ancho se reserva SIEMPRE como si hubiera segundos: la zona del clic derecho no cambia de
            tamaño al activarlos o quitarlos. La fuente es monoespaciada, así que los caracteres de
            la hora con segundos dan el ancho exacto (y con AM/PM, el formato 12 h también). */}
        <label
          cssClasses={["qs-clock"]}
          label={time}
          halign={Gtk.Align.START}
          xalign={0}
          widthChars={timeFormat((formato) => formatClock(HORA_MAS_ANCHA, formato, true).length)}
        >
          <Gtk.GestureClick
            button={3}
            onPressed={() => setSegundosForzados(!segundosActivos())}
          />
        </label>
        <TextoAcotadoQs cssClasses={["qs-date"]} label={date} />
      </box>
      <box spacing={0} valign={Gtk.Align.CENTER} halign={Gtk.Align.END} cssClasses={["qs-header-actions"]}>
        {/* Modo ahorro: fuerza el ahorro de energía (forcePowerSave), el mismo
            interruptor de Ajustes > Energía. A la izquierda del modo juego. */}
        <button
          cssClasses={["bar-pill", "nb-pill"]}
          onClicked={() => setForcePowerSave(!forcePowerSave.get())}
        >
          <label
            cssClasses={forcePowerSave((a) => a ? ["nb-icon", "ps-icon", "active"] : ["nb-icon", "ps-icon"])}
            label="󰌪"
          />
        </button>
        {/* Modo juego (Feral GameMode). Oculto si el paquete no está instalado:
            sin `gamemoded` el botón no podría hacer nada. */}
        <button
          visible={gamemodeAvailable}
          cssClasses={["bar-pill", "nb-pill"]}
          onClicked={toggleGamemode}
        >
          <label
            cssClasses={gamemodeActive((a) => a ? ["nb-icon", "gm-icon", "active"] : ["nb-icon", "gm-icon"])}
            label={GAME_GLYPH}
          />
        </button>
        {/* Clic: abre el panel. Clic DERECHO: alterna el "no molestar" del
            daemon, igual que el botón de notificaciones de la barra
            (`modulos/barra/indicadores/notificaciones/BotonNotificaciones.tsx`).
            El icono refleja el estado para que el silencio no sea invisible. */}
        <button
          cssClasses={["bar-pill", "nb-pill"]}
          onClicked={alternarPanelNotificaciones}
        >
          <Gtk.GestureClick
            button={3}
            onPressed={() => { notifd.dontDisturb = !notifd.dontDisturb }}
          />
          <label
            cssClasses={createComputed([dnd, notifs], (d, n) =>
              d ? ["nb-icon", "dnd"] : n.length > 0 ? ["nb-icon", "has-notifs"] : ["nb-icon"])}
            label={dnd((d) => d ? "󰪑" : "󰂚")}
          />
        </button>
      </box>
    </box>
  )
}

// ── Section 2: Tiles ──────────────────────────────────────────────────────────

// ── Network Speed Logic (Global) ──────────────────────────────────────────────
const [netSpeed, setNetSpeed] = createState({ up: "0B", down: "0B" })
let lastBytes = { up: 0, down: 0, time: 0 }

// Lee /proc/net/dev en el propio proceso: es un fichero de kernel diminuto y
// leerlo cuesta microsegundos, frente al `bash -c cat` que se lanzaba cada
// segundo con el panel abierto.
const sampleNetSpeed = () => {
  try {
    const [ok, contenido] = GLib.file_get_contents("/proc/net/dev")
    if (!ok) return
    const total = sumarBytesInterfaces(new TextDecoder().decode(contenido))
    const now = Date.now()
    if (lastBytes.time > 0) {
      const segundos = (now - lastBytes.time) / 1000
      const down = formatearVelocidad(bytesPorSegundo(lastBytes.down, total.bajada, segundos))
      const up = formatearVelocidad(bytesPorSegundo(lastBytes.up, total.subida, segundos))
      // Con la red en reposo el texto no cambia: sin emitir no se reevalúa el tile ni cada fila.
      const actual = netSpeed.get()
      if (actual.down !== down || actual.up !== up) setNetSpeed({ down, up })
    }
    lastBytes = { down: total.bajada, up: total.subida, time: now }
  } catch (error) {
    console.warn("No se pudo leer la velocidad de red:", error)
  }
}

// El muestreo de velocidad solo corre mientras QS está abierto (se abre poco):
// arranca al abrir y se detiene al cerrar, en vez de un timer eterno gateado que
// despertaba la CPU 1×/s siempre. Al abrir se resiembra lastBytes para que el
// primer tick no calcule un pico sobre todo el tiempo que estuvo cerrado.
let netSpeedTimer: number | null = null
// OJO: el callback de subscribe en gnim se invoca SIN argumentos, hay que leer
// .get() dentro (no `subscribe((v) => …)`, que daría v === undefined siempre).
quickSettingsVisible.subscribe(() => {
  if (quickSettingsVisible.get()) {
    if (netSpeedTimer !== null) return
    lastBytes = { up: 0, down: 0, time: 0 }
    sampleNetSpeed()
    netSpeedTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
      sampleNetSpeed()
      return GLib.SOURCE_CONTINUE
    })
  } else if (netSpeedTimer !== null) {
    GLib.source_remove(netSpeedTimer)
    netSpeedTimer = null
    setNetSpeed({ up: "0B", down: "0B" })
  }
})

function QsTiles({ onWifiClick, onBluetoothClick, onDisplayClick, onAudioClick, onMicClick, onCamaraClick }: {
  onWifiClick: () => void,
  onBluetoothClick: () => void,
  onDisplayClick: () => void,
  onAudioClick: () => void,
  onMicClick: () => void,
  onCamaraClick: () => void
}) {
  const network = AstalNetwork.get_default()
  const wifi = network.wifi
  const estadoWifi = observarEstadoWifi()
  const bt = AstalBluetooth.get_default()
  const hypr = AstalHyprland.get_default()

  // Tile de red consciente de ethernet: si network.primary es WIRED y el cable
  // está activo, muestra el nombre del perfil de NetworkManager (p. ej. "Casa");
  // si no, mantiene el comportamiento WiFi de siempre mostrando el SSID.
  const NET_P  = AstalNetwork.Primary
  const NET_DS = AstalNetwork.DeviceState
  const ETHERNET_GLYPH = "󰈀"   // nf-md-ethernet
  const computeNetTile = () => {
    const wired = network.wired
    const onWired = network.primary === NET_P.WIRED
      && !!wired && wired.state === NET_DS.ACTIVATED
    if (onWired) return {
      icon: ETHERNET_GLYPH,
      label: network.client.get_primary_connection()?.get_id() || "Ethernet",
      active: true,
    }
    const actual = estadoWifi.get()
    return { icon: "󰤨", label: actual.conectada ? actual.ssid || "Wi-Fi" : "Wi-Fi", active: actual.habilitada }
  }
  const [netTile, setNetTile] = createState(computeNetTile())
  const syncNetTile = () => {
    const siguiente = computeNetTile()
    const anterior = netTile.get()
    if (siguiente.icon !== anterior.icon || siguiente.label !== anterior.label || siguiente.active !== anterior.active)
      setNetTile(siguiente)
  }
  // Los servicios viven toda la sesión y el panel solo lo que dure su monitor: todo se suelta con él.
  const ciclo = crearCicloVida()
  ciclo.conectarSenales(network, ["notify::primary", "notify::wired", "notify::wifi"], syncNetTile)
  onCleanup(estadoWifi.subscribe(syncNetTile))
  if (network.wired) {
    ciclo.conectarSenales(network.wired, ["notify::state"], syncNetTile)
  }
  ciclo.conectarSenales(network.client, ["notify::primary-connection"], syncNetTile)
  const conexion = network.client.get_primary_connection()
  if (conexion) ciclo.conectarSenales(conexion, ["notify::id"], syncNetTile)
  onCleanup(quickSettingsVisible.subscribe(() => {
    if (quickSettingsVisible.get()) { refrescarEstadoWifi(); syncNetTile() }
  }))

  // Estado ÚNICO del tile de Bluetooth: icono, texto y CSS (`active`) salen del
  // mismo objeto y del mismo setter. Antes el CSS venía por su cuenta de un
  // `createComputed` sobre `createBinding(bt, "isPowered")` mientras el texto
  // salía de aquí: dos lecturas del mismo hecho actualizadas por handlers
  // distintos de `notify::is-powered`, que GObject invoca en orden de conexión.
  // El del texto se conecta aquí (construcción del componente) y el del binding
  // al renderizar, o sea después, así que el CSS iba un handler por detrás y los
  // dos se contradecían — medido: `CSS=ACTIVE` con `TEXTO="Desactivado"`. Con una
  // sola fuente no hay dos relojes que sincronizar.
  const leerBtInfo = () => getBluetoothTileInfo(!!bt.adapter, bt.isPowered, bt.get_devices())
  const [btInfoState, setBtInfoState] = createState(leerBtInfo())
  const syncBtInfo = () => setBtInfoState(leerBtInfo())
  // Conectar/desconectar un dispositivo YA emparejado no toca la lista, así que
  // `notify::devices` no salta y el tile se quedaba en "Desconectado" con los
  // cascos puestos. `is-connected` ("true si alguno de los devices está
  // conectado") es justo esa señal.
  ciclo.conectarSenales(bt, [
    "notify::is-powered", "notify::is-connected", "notify::devices", "notify::adapter",
    "adapter-added", "adapter-removed",
  ], syncBtInfo)
  // Y un resembrado al ABRIR el panel, igual que el tile de red.
  //
  // No sustituye a las señales: cubre que se pierda alguna. `btInfoState` es una FOTO, y una foto
  // que se pierda una emisión miente el resto de la sesión; el interruptor del submenú de
  // Bluetooth es un `createBinding`, que relee la propiedad y por tanto se recompone solo. Esa
  // asimetría es exactamente el síntoma reportado —el texto en "Desactivado" con el interruptor
  // encendido—, así que la foto necesita un punto de reconciliación con lo real, y abrir el panel
  // es el único momento en que alguien mira el tile. No se ha aislado qué emisión concreta se
  // pierde (el ciclo quitar/poner adaptador de AstalBluetooth acaba siempre en un `sync()` que
  // debería notificar), así que esto ataca la clase entera en vez de un caso.
  onCleanup(quickSettingsVisible.subscribe(() => { if (quickSettingsVisible.get()) syncBtInfo() }))

  // Monitor enfocado: antes un sondeo `hyprctl activeworkspace -j | jq` cada 5s
  // (con el panel abierto). `focused-monitor` es una propiedad real de
  // AstalHyprland con `notify`, así que se sigue por evento — mismo patrón que
  // los tiles de red y Bluetooth de arriba, incluido el resembrado al abrir
  // por si se pierde una emisión con el panel cerrado.
  const leerMonitor = () => hypr.get_focused_monitor()?.name ?? "Monitor"
  const [monitor, setMonitor] = createState(leerMonitor())
  const syncMonitor = () => setMonitor(leerMonitor())
  ciclo.conectarSenales(hypr, ["notify::focused-monitor"], syncMonitor)
  onCleanup(quickSettingsVisible.subscribe(() => { if (quickSettingsVisible.get()) syncMonitor() }))

  const wp = AstalWp.get_default()
  const speaker = wp?.audio?.defaultSpeaker
  const mic = wp?.audio?.defaultMicrophone

  const speakerVol = speaker ? createBinding(speaker, "volume") : null
  const speakerMute = speaker ? createBinding(speaker, "mute") : null
  const micVol = mic ? createBinding(mic, "volume") : null
  const micMute = mic ? createBinding(mic, "mute") : null

  // Icono, subtítulo y resaltado del tile de cámara, del MISMO objeto y el mismo
  // cómputo (la lección del tile de Bluetooth). Las cuatro dependencias van en la
  // forma de ARRAY: con la forma de función y un `&&` por medio, `createComputed`
  // solo se suscribe a lo que leyó en la primera pasada — ver el comentario largo
  // de `indicadores/audio/Microfono.tsx`.
  const infoCamara = createComputed(
    [camaras, estadoCamara, usoCamara, camaraBloqueada],
    (lista, estado, uso, bloqueada) => resumenTileCamara(lista, estado.preferida, uso, bloqueada),
  )

  function volIcon(v: number, m: boolean) {
    if (m || v === 0) return "󰝟"
    if (v < 0.33) return "󰕿"
    if (v < 0.66) return "󰖀"
    return "󰕾"
  }

  return (
    <box cssClasses={["qs-tiles"]} spacing={6} hexpand homogeneous>
      <box orientation={Gtk.Orientation.VERTICAL} spacing={6} hexpand>
        <QsTile
          icon={netTile((t) => t.icon)}
          iconWidget={
            <box cssClasses={["qs-tile-net-icon"]} valign={Gtk.Align.CENTER}>
              <label
                cssClasses={["qs-tile-icon"]}
                label={ETHERNET_GLYPH}
                visible={netTile((t) => t.icon === ETHERNET_GLYPH)}
              />
              <BarrasSenalWifi
                cssClasses={["qs-tile-icon", "qs-tile-wifi-signal"]}
                visible={netTile((t) => t.icon !== ETHERNET_GLYPH)}
                intensidad={createComputed([estadoWifi], (s) => s.intensidad)}
              />
            </box>
          }
          label={netTile((t) => t.label)}
          subtitle={netSpeed((s) => `󰇚${s.down} 󰕒${s.up}`)}
          active={netTile((t) => t.active)}
          onToggle={onWifiClick}
          onRightClick={() => wifi && execAsync(["nmcli", "radio", "wifi", wifi.enabled ? "off" : "on"])
            .catch((error) => console.error("WiFi Radio Error:", error))}
        />
        <QsTile
          icon={speakerVol && speakerMute ? speakerVol((v) => volIcon(v, speakerMute())) : "󰕾"}
          label="Volumen"
          subtitle={speakerVol ? speakerVol((v) => `${Math.round(v * 100)}`) : "—"}
          active={speakerMute ? speakerMute((m) => !m) : true}
          onToggle={onAudioClick}
          onRightClick={() => { if (speaker) speaker.mute = !speaker.mute }}
        />
        <QsTile
          icon="󰍹"
          label="Pantalla"
          subtitle={monitor}
          active={nightOn}
          onToggle={onDisplayClick}
          onRightClick={() => toggleNightNow()}
        />
      </box>
      <box orientation={Gtk.Orientation.VERTICAL} spacing={6} hexpand>
        <QsTile
          icon={btInfoState((i) => i.icon)}
          label="Bluetooth"
          subtitle={btInfoState((i) => i.label)}
          active={btInfoState((i) => i.active)}
          onToggle={onBluetoothClick}
          onRightClick={() => { void fijarEnergiaBluetooth(!bt.isPowered) }}
        />
        <QsTile
          icon={micMute ? micMute((m) => m ? "󰍭" : "󰍬") : "󰍬"}
          label="Micrófono"
          // `porcentajeMic`, NO `v * 100`: la entrada tiene su propia escala (ver
          // `servicios/multimedia/volumenMicrofono.ts`). Con el crudo, esta
          // pastilla decía 40 mientras su propio submenú decía 100.
          subtitle={micVol ? micVol((v) => `${porcentajeMic(v)}`) : "—"}
          active={micMute ? micMute((m) => !m) : true}
          onToggle={onMicClick}
          onRightClick={() => { if (mic) mic.mute = !mic.mute }}
        />
        {/* Cámara. `visible` atado a `hayCamara`: en un sobremesa sin webcam el
            tile NO existe (GTK no asigna ni reserva espacio a un hijo invisible,
            así que tampoco deja el hueco ni el `spacing` de la columna). Aparece
            y desaparece en caliente al enchufar o quitar una USB, porque
            `hayCamara` cuelga de los `uevent` de udev. */}
        <QsTile
          visible={hayCamara}
          icon={infoCamara((i) => i.icono)}
          label="Cámara"
          subtitle={infoCamara((i) => i.subtitulo)}
          active={infoCamara((i) => i.activo)}
          avisoActivo={infoCamara((i) => i.enUso)}
          claseActiva="qs-tile-camara-uso"
          onToggle={onCamaraClick}
          // Clic derecho = bloquear/desbloquear, que es lo que anuncia el
          // resaltado, igual que en los demás tiles. La guarda de "ocupado" es
          // la misma que deja insensible el interruptor del submenú: `udevadm
          // settle` tarda un instante y dos órdenes seguidas se pisarían.
          onRightClick={() => {
            if (bloqueoDisponible.get() && !bloqueoOcupado.get()) alternarBloqueo()
          }}
        />
      </box>
    </box>
  )
}


// ── Section 5: Brightness ─────────────────────────────────────────────────────

function QsDisplayMenu({ onBack }: { onBack: () => void }) {
  const [selectedName, setSelectedName] = createState<string>("")

  // El poller de monitores vive en display/service (ref-counted, compartido con
  // la sección Pantalla de Ajustes). Este menú lo adquiere solo con QS abierto Y
  // en la vista "display", y lo libera al salir. Una sola vez cada cosa: hay un menú por monitor y se
  // reevalúa con cada cambio de vista, y soltar sin haber pedido paraba el sondeo de Ajustes > Pantalla.
  let sondeando = false
  const sondear = (quiere: boolean) => {
    if (quiere === sondeando) return
    sondeando = quiere
    if (quiere) acquirePoll()
    else releasePoll()
  }
  const evalPoll = () => sondear(quickSettingsVisible.get() && qsView.get() === "display")
  onCleanup(quickSettingsVisible.subscribe(evalPoll))
  onCleanup(qsView.subscribe(evalPoll))
  // Un monitor que se va con su vista abierta se lleva también su sondeo.
  onCleanup(() => sondear(false))

  // Corrige la selección si el monitor elegido desaparece (desconexión) o si aún
  // no hay ninguno: cae al enfocado o al primero.
  const fixSelection = () => {
    const list = monitors.get()
    if (list.length && !list.some((m: any) => m.name === selectedName.get())) {
      const f = list.find((m: any) => m.focused) || list[0]
      setSelectedName(f ? f.name : "")
    }
  }
  onCleanup(monitors.subscribe(fixSelection))
  fixSelection()

  const selected = createComputed(() => {
    const list = monitors()
    const name = selectedName()
    return list.find((m: any) => m.name === name) || null
  })

  const enabledCount = () => monitors().filter((m: any) => !m.disabled).length
  const canDisable = (mon: any) => mon.disabled || enabledCount() > 1

  const brightScale = makeScale(
    ["qs-slider", "brightness"],
    () => brightness.get(),
    (v) => {
      applyBrightness(v)
      saveDisplayConfig()
    },
    (cb) => onCleanup(brightness.subscribe(cb)),
  )

  const tempScale = makeScale(
    ["qs-slider", "temperature"],
    () => (nightLightTemp.get() - 1500) / 4500,
    (v) => setManualTemp(Math.round(v * 4500 + 1500)),
    (cb) => onCleanup(nightLightTemp.subscribe(cb)),
  )
  onCleanup(nightLightTemp.subscribe(() => { tempScale.adjustment.value = (nightLightTemp.get() - 1500) / 4500 }))

  return (
    <overlay cssClasses={["display-select-host"]} hexpand>
    <box cssClasses={["qs-display-menu"]} orientation={Gtk.Orientation.VERTICAL} spacing={5} hexpand>
      <QsMenuHeader title="Pantalla" onBack={onBack} />

      {/* Selector de monitor — innecesario si solo hay una pantalla. */}
      <With value={createComputed(() => monitors().length > 1)}>
        {(hasMultipleMonitors: boolean) => hasMultipleMonitors && (
          <box orientation={Gtk.Orientation.VERTICAL} spacing={5}>
            <label
              cssClasses={["qs-dropdown-header", "qs-display-detected-title"]}
              label="PANTALLAS DETECTADAS"
              halign={Gtk.Align.START}
              marginStart={10}
              marginEnd={10}
            />
            <box cssClasses={["qs-display-monitor-tabs"]} spacing={6} marginStart={10} marginEnd={10}>
              {/* Indexado por conector: `monitors` se repuebla con objetos NUEVOS en
                  cada sondeo de `hyprctl monitors -j` (cada 2 s mientras esta vista
                  está abierta), así que sin clave bastaba mover el foco de pantalla
                  para rehacer todas las pastillas. El punto de foco es lo único que
                  cambia, y por eso se lee del state en vez del objeto capturado.
                  Con una sola pantalla la lista vale vacía: al desechar el <With> esta rama, gnim
                  aún avisa una vez al <For>, que crearía una pastilla que ya no limpia nadie. */}
              <For each={monitors((lista: any[]) => lista.length > 1 ? lista : [])} id={(m: any) => m.name}>
                {(m: any) => (
                  <button
                    cssClasses={selectedName((n) => n === m.name ? ["qs-display-monitor-pill", "active"] : ["qs-display-monitor-pill"])}
                    onClicked={() => setSelectedName(m.name)}
                  >
                    <box spacing={5} valign={Gtk.Align.CENTER}>
                      <label
                        cssClasses={["qs-display-monitor-dot"]}
                        label="●"
                        visible={monitors((lista: any[]) =>
                          !!lista.find((actual: any) => actual.name === m.name)?.focused)}
                      />
                      <label label={m.name} ellipsize={3} maxWidthChars={14} />
                    </box>
                  </button>
                )}
              </For>
            </box>
          </box>
        )}
      </With>

      {/* Gestión del monitor seleccionado */}
      <box cssClasses={["qs-section", "qs-display-panel"]} orientation={Gtk.Orientation.VERTICAL} spacing={6}
        visible={createComputed(() => monitors().length > 1)}>
        {/* Encendido */}
        <box spacing={6} visible={createComputed(() => monitors().length > 1)}>
          <label cssClasses={["qs-section-icon"]} label="󰍹" />
          <label cssClasses={["qs-section-label"]} label="Encendido" hexpand halign={Gtk.Align.START} />
          <Interruptor
            activo={createComputed(() => { const s = selected(); return s ? !s.disabled : false })}
            alAlternar={() => {
              const s = selected(); if (!s) return
              if (!s.disabled && !canDisable(s)) return // guarda: no apagar el último activo
              applyPatch(s, { enabled: s.disabled })
            }}
          />
        </box>

        {/* Controles (ocultos si el monitor está apagado) */}
        <box orientation={Gtk.Orientation.VERTICAL} spacing={3}
          visible={createComputed(() => { const s = selected(); return !!s && !s.disabled })}>

          {/* Los ajustes de modo solo son útiles al gestionar varias pantallas. */}
          <With value={createComputed(() => monitors().length > 1)}>
            {(hasMultipleMonitors: boolean) => hasMultipleMonitors && (
              <box orientation={Gtk.Orientation.VERTICAL} spacing={3}>
                {/* Resolución (lista general — Hyprland acepta modos no nativos) */}
                <box orientation={Gtk.Orientation.VERTICAL} spacing={0} cssClasses={["qs-display-compact-field"]}>
                  <label cssClasses={["qs-dropdown-header"]} label="RESOLUCIÓN" halign={Gtk.Align.START} />
                  <DisplaySelect
                    compact
                    current={createComputed(() => { const s = selected(); return s ? `${s.width}×${s.height}` : "—" })}
                    options={createComputed(() => {
                      const s = selected()
                      if (!s || s.disabled) return []
                      return resolutionOptions(s.availableModes).map(o => ({
                        label: o.label, value: o.key, active: s.width === o.w && s.height === o.h,
                      }))
                    })}
                    onSelect={(value) => {
                      const s = selected(); if (!s) return
                      applyPatch(s, { mode: `${value}@${s.refreshRate.toFixed(2)}Hz` })
                    }}
                  />
                </box>

                {/* Frecuencia */}
                <box orientation={Gtk.Orientation.VERTICAL} spacing={0} cssClasses={["qs-display-compact-field"]}>
                  <label cssClasses={["qs-dropdown-header"]} label="FRECUENCIA" halign={Gtk.Align.START} />
                  <DisplaySelect
                    compact
                    current={createComputed(() => { const s = selected(); return s ? `${Math.round(s.refreshRate)} Hz` : "—" })}
                    options={createComputed(() => {
                      const s = selected()
                      if (!s || s.disabled) return []
                      return refreshOptions(s.availableModes).map(o => ({
                        label: `${o.hz} Hz`, value: o.raw, active: Math.round(s.refreshRate) === o.hz,
                      }))
                    })}
                    onSelect={(value) => {
                      const s = selected(); if (!s) return
                      applyPatch(s, { mode: `${s.width}x${s.height}@${value}Hz` })
                    }}
                  />
                </box>

                {/* Escala */}
                <box orientation={Gtk.Orientation.VERTICAL} spacing={0} cssClasses={["qs-display-compact-field"]}>
                  <label cssClasses={["qs-dropdown-header"]} label="ESCALA" halign={Gtk.Align.START} />
                  <DisplaySelect
                    compact
                    current={createComputed(() => { const s = selected(); return s ? matchScalePreset(s.scale).toFixed(2) : "—" })}
                    options={createComputed(() => {
                      const s = selected()
                      if (!s || s.disabled) return []
                      const cur = matchScalePreset(s.scale)
                      return SCALE_PRESETS.map(sc => ({ label: sc.toFixed(2), value: String(sc), active: sc === cur }))
                    })}
                    onSelect={(value) => {
                      const s = selected(); if (!s) return
                      applyPatch(s, { scale: Number(value) })
                    }}
                  />
                </box>
              </box>
            )}
          </With>

          {/* Duplicar (mirror) — solo con 2+ monitores */}
          <box orientation={Gtk.Orientation.VERTICAL} spacing={0} cssClasses={["qs-display-compact-field"]}
            visible={createComputed(() => monitors().length > 1)}>
            <label cssClasses={["qs-dropdown-header"]} label="DUPLICAR EN" halign={Gtk.Align.START} />
            <DisplaySelect
              compact
              current={createComputed(() => {
                const s = selected()
                return s && s.mirrorOf && s.mirrorOf !== "none" ? s.mirrorOf : "Ninguno"
              })}
              options={createComputed(() => {
                const s = selected()
                if (!s) return []
                const noMirror = !s.mirrorOf || s.mirrorOf === "none"
                const opts = [{ label: "Ninguno", value: "none", active: noMirror }]
                for (const m of monitors()) {
                  if (m.name === s.name) continue
                  opts.push({ label: m.name, value: m.name, active: s.mirrorOf === m.name })
                }
                return opts
              })}
              onSelect={(value) => {
                const s = selected(); if (!s) return
                applyPatch(s, { mirrorOf: value })
              }}
            />
          </box>
        </box>
      </box>

      {/* Brillo + Luz nocturna. El brillo solo se muestra si hay backend (panel interno o
          DDC/CI); ver `display/brightness.ts`. */}
      <box cssClasses={["qs-section", "qs-display-panel"]} orientation={Gtk.Orientation.VERTICAL} spacing={6}>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={0} visible={brightnessSupported}>
          <box spacing={7}>
            <label cssClasses={["qs-section-icon"]} label="󰃟" />
            <label cssClasses={["qs-section-label"]} label="Brillo" hexpand halign={Gtk.Align.START} />
            <InlineEditableValue
              display={brightness((v) => `${Math.round(v * 100)}`)}
              getValue={() => brightness.get() * 100}
              onCommit={(value) => {
                applyBrightness(value / 100)
                saveDisplayConfig()
              }}
              min={0} max={100}
              labelClass="qs-section-pct"
              tooltip=""
              widthRequest={28}
              centrado
            />
          </box>
          {conMarcaEnPista(brightScale, DIM_FLOOR, { desfaseY: 2 })}
        </box>

        <box orientation={Gtk.Orientation.VERTICAL} spacing={2} cssClasses={["qs-night-light-block"]}>
          <box spacing={7}>
            <label cssClasses={["qs-section-icon"]} label="󰌾" />
            <label cssClasses={["qs-section-label"]} label="Luz nocturna" hexpand halign={Gtk.Align.START} />
            <InlineEditableValue
              display={nightLightTemp((t) => `${t}K`)}
              getValue={() => nightLightTemp.get()}
              onCommit={(value) => setManualTemp(value)}
              min={1500} max={6000}
              maxLength={4}
              labelClass="qs-section-pct"
              tooltip=""
              widthRequest={40}
              centrado
            />
            <Interruptor activo={nightOn} alAlternar={() => toggleNightNow()} />
          </box>
          {tempScale}
        </box>

        <ModosPantallaQs />
      </box>
    </box>
    </overlay>
  )
}

// ── Section 6: Footer ─────────────────────────────────────────────────────────

function QsFooter() {
  const user = GLib.get_user_name() ?? "user"
  const host = GLib.get_host_name() ?? "host"
  const initials = user.slice(0, 2).toUpperCase()

  return (
    <box cssClasses={["qs-footer"]} spacing={10}>
      <box cssClasses={["qs-user-block"]} spacing={10} hexpand>
        <ProfileAvatar
          size={34}
          fallbackLabel={initials}
          fallbackCssClasses={["qs-avatar"]}
          borderWidth={2}
          borderRgba={[203 / 255, 166 / 255, 247 / 255, 0.45]}
        />
        <box orientation={Gtk.Orientation.VERTICAL} spacing={1} valign={Gtk.Align.CENTER} hexpand>
          <TextoAcotadoQs cssClasses={["qs-username"]} label={user} />
          <TextoAcotadoQs cssClasses={["qs-hostname"]} label={`@${host}`} />
        </box>
      </box>

      <button
        cssClasses={["qs-icon-btn", "qs-user-settings-btn"]}
        onClicked={() => openSettingsPanel()}
        valign={Gtk.Align.CENTER}
        hexpand={false}
      >
        <TextoCentradoPorTinta texto="󰒓" />
      </button>

    </box>
  )
}


// ── Bluetooth Menu ────────────────────────────────────────────────────────────
// Una MAC con `:` o `-`. Constante de módulo: un literal dentro de la función se re-creaba en cada llamada.
const REGEX_MAC = /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i

// Ordena por nombre en minúsculas calculado UNA vez por elemento (no dos `toLowerCase()` por
// comparación). `conectadosPrimero` lee `connected` una sola vez, no dentro del comparador.
function ordenarPorNombre(lista: any[], clave: (dev: any) => string, conectadosPrimero = false) {
  const filas = lista.map((dev) => ({
    dev,
    conectado: conectadosPrimero && !!dev.connected,
    clave: clave(dev).toLowerCase(),
  }))
  filas.sort((a, b) => a.conectado !== b.conectado
    ? (a.conectado ? -1 : 1)
    : a.clave.localeCompare(b.clave))
  return filas.map((fila) => fila.dev)
}

function QsBluetoothMenu({ onBack }: { onBack: () => void }) {
  const bt = AstalBluetooth.get_default()
  const btPowered = createBinding(bt, "isPowered")
  const [btSupported, setBtSupported] = createState(!!bt.adapter)
  const [devices, setDevices] = createState<any[]>(bt.get_devices())
  const [showUnnamed, setShowUnnamed] = createState(false)
  const [search, setSearch] = createState("")

  const matchesSearch = (dev: any, query: string) => {
    if (!query) return true
    return [dev.alias, dev.name, dev.address]
      .some((v) => v && String(v).toLowerCase().includes(query))
  }

  // ── Cambios de PROPIEDAD de cada dispositivo ────────────────────────────────
  // `notify::devices` y `device-added`/`device-removed` solo hablan de ALTAS y
  // BAJAS en la lista: si un dispositivo YA descubierto cambia de nombre o de
  // estado, no salta ninguna señal del objeto raíz — el mismo agujero que ya
  // documenta el tile más arriba ("`notify::devices` no salta y el tile se
  // quedaba en Desconectado con los cascos puestos").
  //
  // Durante el discovery ese caso es la NORMA, no la excepción: BlueZ publica el
  // dispositivo en cuanto lo oye, con solo la MAC, y resuelve el nombre unos
  // segundos más tarde. Antes eso se tapaba con un `setInterval(update, 1000)`
  // que vivía lo que durase el escaneo. Escuchar a cada dispositivo cuesta lo
  // mismo de escribir, no despierta a nadie cuando no pasa nada, y de paso cubre
  // lo que el intervalo NO cubría: fuera de un escaneo no había refresco
  // ninguno, así que conectar unos cascos desde el propio aparato no se veía en
  // la lista hasta el siguiente escaneo.
  //
  // Las suscripciones se rehacen en cada `update()` (altas nuevas) y se sueltan
  // las de los dispositivos que ya no están: sin eso, un escaneo largo en una
  // zona concurrida deja cientos de handlers colgando de objetos muertos. Al SALIR
  // de la vista (o perder el adaptador) se sueltan todas, `wireDevices([])`: fuera de
  // ella `update()` no corre, así que los dispositivos dados de baja con el panel
  // cerrado se quedaban retenidos, con sus handlers, hasta la siguiente entrada.
  //
  // `trusted` no está: ni la fila ni el orden lo usan, y reconstruir la lista por eso era trabajo
  // perdido (al emparejar llega junto a `paired`/`connected`).
  const devSignals = new Map<any, number[]>()
  const DEV_PROPS = [
    "notify::alias", "notify::name", "notify::icon",
    "notify::connected", "notify::paired",
  ]
  const wireDevices = (lista: any[]) => {
    const vivos = new Set(lista)
    for (const [dev, ids] of devSignals) {
      if (vivos.has(dev)) continue
      for (const id of ids) { try { dev.disconnect(id) } catch {} }
      devSignals.delete(dev)
    }
    for (const dev of lista) {
      if (devSignals.has(dev)) continue
      const ids: number[] = []
      // El guard de `inBtView` va DENTRO de `programarUpdate`, no alrededor del connect:
      // evaluarlo aquí lo congelaría al valor del momento del alta.
      for (const sig of DEV_PROPS) {
        try { ids.push(dev.connect(sig, programarUpdate)) } catch {}
      }
      devSignals.set(dev, ids)
    }
  }

  const update = () => {
    // Un `update()` directo absorbe al pendiente: haría exactamente lo mismo.
    if (updatePendiente !== null) { GLib.source_remove(updatePendiente); updatePendiente = null }
    if (volcandoCacheBt.get()) return
    const lista = bt.get_devices()
    wireDevices(lista)
    setDevices(lista)
  }

  // Cada `update()` es caro (array nuevo → los tres bloques recalculan y cada `<For>` reordena a
  // todos sus hijos), y un solo cambio dispara varias señales a la vez: `notify::devices` y
  // `device-added` por la misma alta, o `paired` + `connected` al emparejar. Las señales piden
  // el refresco con esto y se atiende UNA vez en el siguiente idle; las acciones del usuario
  // (entrar en la vista, encender el BT) llaman a `update()` directo, que quiere ser inmediato.
  let updatePendiente: number | null = null
  const programarUpdate = () => {
    if (!inBtView() || updatePendiente !== null) return
    updatePendiente = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      updatePendiente = null
      if (inBtView()) update()
      return GLib.SOURCE_REMOVE
    })
  }

  // ── El discovery vive lo que dura la VISTA, no un contador ──────────────────
  // Antes el escaneo era una RÁFAGA con `duration` (5 s al entrar, 15 s desde el
  // botón) y al agotarse se llamaba a `stop_discovery()`. Sin discovery activo
  // BlueZ no vuelve a oír a nadie: a partir de ese segundo 5 la lista quedaba
  // CONGELADA mientras el usuario seguía mirándola, y poner un aparato en modo
  // visible después de entrar en la sección no aparecía nunca — había que pulsar
  // refrescar a mano, que es exactamente el síntoma reportado. Ahora el discovery
  // se arranca al entrar en la vista (o al encender el BT dentro de ella) y solo
  // se corta donde ya se cortaba: al salir de la sección o al cerrar el panel
  // (`stopScan`, que sigue siendo el único que apaga la radio de búsqueda).
  //
  // El estado del escaneo (en marcha, volcado de caché, vigilante, reintentos) vive en
  // `servicios/bluetooth/descubrimiento.ts` y es UNO para todas las instancias de este menú (una
  // por monitor): cada una solo declara si le interesa. Antes cada instancia llamaba a
  // `start_discovery()` por su cuenta y BlueZ contestaba InProgress a todas menos a la primera.
  const clienteDescubrimiento = {}
  const stopScan = () => soltarDescubrimiento(clienteDescubrimiento)
  const scan = () => {
    if (!btSupported.get() || !bt.isPowered) return
    pedirDescubrimiento(clienteDescubrimiento)
  }

  // El botón de refrescar reinicia el ciclo de inquiry y quita la pausa tras un fallo, que es lo
  // único que puede hacer un usuario cuando la lista se ha quedado a medias.
  const rescan = () => {
    if (!btSupported.get() || !bt.isPowered) return
    pedirDescubrimiento(clienteDescubrimiento)
    reiniciarDescubrimiento()
  }
  // Al terminar el volcado inicial de la caché, la lista se recompone una vez.
  onCleanup(volcandoCacheBt.subscribe(() => { if (!volcandoCacheBt.get() && inBtView()) update() }))

  // A diferencia de NetworkManager (que reescanea solo al encender la radio WiFi),
  // BlueZ NO inicia discovery al encender el adaptador: hay que llamar a
  // start_discovery() explícitamente. Por eso, además de escanear al ENTRAR en la
  // vista con el BT ya encendido, hay que reintentar el escaneo cuando el usuario
  // enciende el BT estando ya dentro de la sección. El adaptador puede tardar unos
  // ms en estar disponible tras el power-on, así que reintentamos brevemente.
  let powerOnTimer: number | null = null
  const clearPowerOnTimer = () => {
    if (powerOnTimer !== null) { clearTimeout(powerOnTimer); powerOnTimer = null }
  }
  // Sin guarda de `escaneandoBt`: con el escaneo ya en marcha por otra instancia, esta tiene que
  // apuntarse igual (`pedirDescubrimiento` es idempotente) o el último en salir no sería el último.
  const autoScan = () => {
    if (!btSupported.get() || !bt.isPowered) return
    if (bt.adapter) { scan(); return }
    // Adaptador aún no listo tras el power-on: reintenta una vez cuando aparezca.
    clearPowerOnTimer()
    powerOnTimer = setTimeout(() => {
      powerOnTimer = null
      if (inBtView() && bt.isPowered && bt.adapter) scan()
    }, 600)
  }

  // Al cerrar el panel: cortar el discovery y todos sus timers (antes la radio
  // seguía escaneando en background hasta agotar el `duration`).
  // Al abrir, resembrar `btSupported` por lo mismo que el tile: es una foto y el adaptador puede
  // haber ido y venido con el panel cerrado.
  onCleanup(quickSettingsVisible.subscribe(() => {
    if (quickSettingsVisible.get()) setBtSupported(!!bt.adapter)
    else { stopScan(); clearPowerOnTimer() }
  }))

  // Solo refrescamos la lista mientras la vista Bluetooth está visible. Con el QS
  // cerrado o en otra pestaña ignoramos las señales: antes cada notify::devices
  // reconstruía la lista aunque nadie la mirara (mismo patrón que el menú WiFi).
  const inBtView = () => qsView.get() === "bluetooth"
  const syncAdapter = () => {
    const supported = !!bt.adapter
    setBtSupported(supported)
    if (!supported) {
      stopScan()
      clearPowerOnTimer()
      wireDevices([])
      setDevices([])
    } else if (inBtView()) {
      update()
      autoScan()
    }
  }
  // Al encender el BT dentro de la sección: refresco inmediato + escaneo activo.
  const ciclo = crearCicloVida()
  ciclo.conectarSenales(bt, ["notify::is-powered"], () => { if (inBtView()) { update(); autoScan() } })
  ciclo.conectarSenales(bt, ["notify::devices", "device-added", "device-removed"], programarUpdate)
  ciclo.conectarSenales(bt, ["notify::adapter", "adapter-added", "adapter-removed"], syncAdapter)
  // La vista puede irse abierta con su monitor: escaneo, temporizadores y señales por aparato.
  ciclo.registrar(() => {
    stopScan()
    clearPowerOnTimer()
    wireDevices([])
    if (updatePendiente !== null) GLib.source_remove(updatePendiente)
  })

  const isMac = (str: string) => REGEX_MAC.test(str)
  const hasRealName = (dev: any) => {
    if (dev.alias && !isMac(dev.alias)) return true;
    if (dev.name && !isMac(dev.name)) return true;
    return false;
  }

  const getDeviceIcon = (dev: any) => {
    const name = (dev.name || dev.alias || "").toLowerCase()
    if (name.includes("head") || name.includes("auric") || dev.icon_name?.includes("head")) return "󰋋"
    if (name.includes("speak") || name.includes("altav") || dev.icon_name?.includes("speak")) return "󰓃"
    if (name.includes("phone") || name.includes("móvil") || dev.icon_name?.includes("phone")) return "󰏲"
    if (name.includes("mouse") || name.includes("ratón") || dev.icon_name?.includes("mouse")) return "󰍽"
    if (name.includes("keyboard") || name.includes("teclado") || dev.icon_name?.includes("keyboard")) return "󰌌"
    return "󰂯"
  }

  // Una sola pasada reparte los dispositivos en los tres bloques (antes eran tres `createComputed`
  // que recorrían la lista entera, normalizaban la búsqueda cada uno y evaluaban `hasRealName`
  // dos veces por dispositivo sin vincular). Los tres accessors de abajo cuelgan de ella.
  const bloques = createComputed(() => {
    const query = search().trim().toLowerCase()
    const vinculados: any[] = []
    const disponibles: any[] = []
    const sinNombre: any[] = []
    for (const d of devices() || []) {
      if (!matchesSearch(d, query)) continue
      if (d.paired || d.connected) vinculados.push(d)
      else if (hasRealName(d)) disponibles.push(d)
      else sinNombre.push(d)
    }
    return {
      vinculados: ordenarPorNombre(vinculados, (d) => d.alias || d.name || d.address || "", true),
      disponibles: ordenarPorNombre(disponibles, (d) => d.alias || d.name || ""),
      sinNombre: ordenarPorNombre(sinNombre, (d) => d.address || ""),
    }
  })
  const pairedBinding = bloques((b) => b.vinculados)
  const availableBinding = bloques((b) => b.disponibles)
  const unnamedBinding = bloques((b) => b.sinNombre)

  const renderDevice = (dev: any) => {
    const connectedBinding = createBinding(dev, "connected");
    const aliasBinding = createBinding(dev, "alias");
    
    return (
      <button
        cssClasses={connectedBinding((c) => {
          const classes = ["qs-wifi-item"];
          if (c) classes.push("active");
          else if (dev.paired) classes.push("known");
          return classes;
        })}
        onClicked={() => {
          if (dev.connected) {
            execAsync(["bluetoothctl", "disconnect", dev.address]).catch(() => {})
          } else {
            execAsync(["bluetoothctl", "connect", dev.address]).catch(() => {})
          }
        }}
      >
        <box spacing={8}>
          <QsRowLabel
            icon={<label cssClasses={["qs-wifi-icon"]} label={aliasBinding(() => getDeviceIcon(dev))} />}
            title={aliasBinding((a) => {
              if (a && !isMac(a)) return a;
              if (dev.name && !isMac(dev.name)) return dev.name;
              return dev.address || "Desconocido";
            })}
            subtitle={
              <label
                label={connectedBinding((c) => c ? "Conectado" : dev.paired ? "Vinculado" : "Disponible")}
                halign={Gtk.Align.START}
                cssClasses={["qs-wifi-sec"]}
              />
            }
          />
          <label
            label="󰄬"
            cssClasses={["qs-wifi-lock"]}
            halign={Gtk.Align.END}
            visible={connectedBinding}
          />
        </box>
      </button>
    )
  }

  // Al entrar en la vista Bluetooth: refresco inmediato desde la caché + escaneo
  // activo (mismo patrón que WiFi). autoScan() es idempotente y no
  // hace nada si el BT está apagado. Al salir, stopScan() lo suelta (el último en soltarlo lo corta).
  onCleanup(qsView.subscribe(() => {
    if (qsView.get() !== "bluetooth") { stopScan(); clearPowerOnTimer(); wireDevices([]); return }
    // Entrar en la vista es una acción del usuario: levanta la pausa tras un fallo del escaneo.
    rearmarDescubrimiento()
    update()
    autoScan()
  }))

  const searchEntry = new Gtk.Entry()
  searchEntry.set_width_chars(1)
  searchEntry.set_max_width_chars(1)
  searchEntry.set_css_classes(["qs-wifi-search-entry"])
  searchEntry.set_placeholder_text("Buscar dispositivos")
  searchEntry.set_hexpand(true)
  searchEntry.set_text(search())
  searchEntry.connect("changed", () => setSearch(searchEntry.text))

  return (
    <box cssClasses={["qs-bluetooth-menu"]} orientation={Gtk.Orientation.VERTICAL} spacing={8}>
      <Gtk.EventControllerKey
        onKeyPressed={(self, keyval, _keycode, state) => btSupported.get()
          ? handleSearchSectionKey(self, searchEntry, keyval, state)
          : false}
      />
      <QsMenuHeader title="Bluetooth" onBack={onBack} titleHexpand={false}>
        <box cssClasses={["qs-wifi-search"]} spacing={0} hexpand valign={Gtk.Align.CENTER} visible={btSupported}>
          {searchEntry}
        </box>
        <button
          cssClasses={["qs-icon-btn"]}
          visible={btSupported}
          onClicked={() => execAsync("blueman-manager").catch(() => {})}
        ><label cssClasses={["qs-glifo-ajustes"]} label="󰒓" /></button>
        <button
          cssClasses={escaneandoBt((s) => s ? ["qs-icon-btn", "scanning"] : ["qs-icon-btn"])}
          visible={btSupported}
          sensitive={createComputed(() => btSupported() && btPowered())}
          onClicked={() => rescan()}
        ><label label="󰑐" /></button>
        <Interruptor
          activo={btPowered}
          clasesAdicionales={["qs-header-toggle"]}
          visible={btSupported}
          alAlternar={() => { void fijarEnergiaBluetooth(!bt.isPowered) }}
        />
      </QsMenuHeader>

      <ListaDesplazableQs visible={btSupported}>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={8}>
          {/* Con el adaptador apagado no se lista nada: BlueZ conserva los
              vinculados, pero no se puede conectar a ninguno, y la lista vacía
              decía «No se encontraron dispositivos» como si hubiera buscado. */}
          <box orientation={Gtk.Orientation.VERTICAL} spacing={8} visible={btPowered}>
            <box orientation={Gtk.Orientation.VERTICAL} spacing={2} visible={pairedBinding((arr) => arr.length > 0)}>
              <label cssClasses={["qs-dropdown-header"]} label="VINCULADOS" halign={Gtk.Align.START} />
              <For each={pairedBinding}>
                {renderDevice}
              </For>
            </box>

            <box orientation={Gtk.Orientation.VERTICAL} spacing={2} visible={availableBinding((arr) => arr.length > 0)}>
              <label cssClasses={["qs-dropdown-header"]} label="DISPONIBLES" halign={Gtk.Align.START} />
              <For each={availableBinding}>
                {renderDevice}
              </For>
            </box>

            <box orientation={Gtk.Orientation.VERTICAL} spacing={2} visible={unnamedBinding((arr) => arr.length > 0)}>
              {/* Botón a todo el ancho, con el número de dispositivos y el chevron a la derecha:
                  antes era un texto de 9 px apagado con un chevron pegado, que no parecía pulsable. */}
              <button
                cssClasses={["qs-bt-otros"]}
                onClicked={() => setShowUnnamed(!showUnnamed.get())}
              >
                <box spacing={8}>
                  <label label="Otros dispositivos (MAC)" cssClasses={["qs-bt-otros-titulo"]} hexpand halign={Gtk.Align.START} />
                  <label label={unnamedBinding((arr) => String(arr.length))} cssClasses={["qs-bt-otros-cuenta"]} valign={Gtk.Align.CENTER} />
                  <label label={showUnnamed((s) => s ? "󰅃" : "󰅀")} cssClasses={["qs-bt-otros-chevron"]} />
                </box>
              </button>
              <revealer revealChild={showUnnamed} transitionType={Gtk.RevealerTransitionType.SLIDE_DOWN} transitionDuration={200}>
                <box orientation={Gtk.Orientation.VERTICAL} spacing={3}>
                  <For each={unnamedBinding}>
                    {renderDevice}
                  </For>
                </box>
              </revealer>
            </box>
          </box>

          <AvisoListaQs
            label={createComputed(() => !btPowered()
              ? "El Bluetooth está desactivado"
              : search().trim() ? "Sin resultados" : "No se encontraron dispositivos")}
            visible={createComputed(() => !btPowered() || (
              pairedBinding().length === 0 && availableBinding().length === 0 && unnamedBinding().length === 0
            ))}
          />
        </box>
      </ListaDesplazableQs>

      <box
        cssClasses={["qs-bt-unsupported"]}
        orientation={Gtk.Orientation.VERTICAL}
        spacing={8}
        visible={btSupported((supported) => !supported)}
        valign={Gtk.Align.CENTER}
        vexpand
      >
        <label cssClasses={["qs-bt-unsupported-icon"]} label="󰂲" />
        <label cssClasses={["qs-bt-unsupported-title"]} label="Bluetooth no compatible" />
        <label
          cssClasses={["qs-bt-unsupported-description"]}
          label="Este equipo no tiene ningún adaptador Bluetooth disponible."
          justify={Gtk.Justification.CENTER}
          wrap
        />
      </box>
    </box>
  )
}

// ── WiFi Menu ─────────────────────────────────────────────────────────────────

function QsWifiMenu({ onBack }: { onBack: () => void }) {
  const network = AstalNetwork.get_default()
  const wifi = network.wifi
  const estadoWifi = observarEstadoWifi()
  const [scanning, setScanning] = createState(false)
  const abrirEditorConexiones = () => {
    execAsync("nm-connection-editor").catch((error) => {
      console.error("No se pudo abrir el editor de conexiones:", error)
    })
  }

  // Las conexiones Ethernet salen de libnm (`servicios/red/estadoEthernet.ts`):
  // `network.wired` de Astal es UN solo dispositivo y no dice si hay más puertos.
  const estadoEthernet = observarEstadoEthernet()
  onCleanup(qsView.subscribe(() => {
    if (qsView.get() === "wifi") refrescarEstadoEthernet()
  }))

  if (!wifi) {
    // Sin Wi-Fi la vista es solo de cable. Con UN puerto Ethernet basta una frase
    // con la red conectada; con varios se listan como píldoras, igual que las redes
    // Wi-Fi, porque una frase no dice cuál de ellos está conectado.
    const variosPuertos = estadoEthernet((e) => e.dispositivos > 1)
    const avisoCable = (e: EstadoEthernet) => {
      if (e.dispositivos === 0) return "Este equipo no tiene red Wi-Fi ni Ethernet"
      if (!e.redHabilitada) return "La red está desactivada"
      if (e.dispositivos === 1 && e.conectadas.length === 1) return `Conectado por Ethernet a ${e.conectadas[0].nombre}`
      return e.dispositivos === 1 ? "El cable Ethernet no está conectado" : "Ninguna conexión Ethernet activa"
    }

    return (
      <box cssClasses={["qs-wifi-menu"]} orientation={Gtk.Orientation.VERTICAL} spacing={8}>
        <QsMenuHeader title="Ethernet" onBack={onBack}>
          <button
            cssClasses={["qs-icon-btn"]}
            onClicked={abrirEditorConexiones}
          ><label cssClasses={["qs-glifo-ajustes"]} label="󰒓" /></button>
        </QsMenuHeader>
        <ListaDesplazableQs>
          <box orientation={Gtk.Orientation.VERTICAL} spacing={2}>
            <box orientation={Gtk.Orientation.VERTICAL} spacing={2} visible={variosPuertos}>
              <For each={estadoEthernet((e) => e.redHabilitada ? e.conectadas : [])}>
                {(conexion) => <FilaEthernetQs conexion={conexion} />}
              </For>
            </box>
            <AvisoListaQs
              label={estadoEthernet(avisoCable)}
              visible={estadoEthernet((e) => e.dispositivos <= 1 || !e.redHabilitada || e.conectadas.length === 0)}
            />
          </box>
        </ListaDesplazableQs>
      </box>
    )
  }

  const [apsVar, setApsVar] = createState<any[]>(wifi.get_access_points())
  const [passwordTarget, setPasswordTarget] = createState<string | null>(null)
  const [passwordStr, setPasswordStr] = createState("")
  const [passwordError, setPasswordError] = createState(false)
  const [wifiNotice, setWifiNotice] = createState("")
  const ssidConectado = () => estadoWifi.get().conectada ? estadoWifi.get().ssid : ""
  const [wifiState, setWifiState] = createState({ ssid: ssidConectado(), connecting: null as string | null })
  const [savedSsids, setSavedSsids] = createState<string[]>([])
  const [search, setSearch] = createState("")
  // NetworkManager gestiona una activación por interfaz, pero dos órdenes
  // solapadas desde la lista podían competir y dejar sus callbacks fuera de orden.
  let conexionWifiEnCurso = false
  let revisionIntentoWifi = 0

  // Lectura síncrona del cliente libnm (`servicios/red/perfilesWifi.ts`): no lanza procesos. Solo
  // publica si la lista cambió; un array nuevo con el mismo contenido repintaba todas las filas.
  const updateSaved = () => {
    try {
      const nuevos = ssidsGuardados()
      const actuales = savedSsids.get()
      if (nuevos.length !== actuales.length || nuevos.some((ssid, i) => ssid !== actuales[i])) setSavedSsids(nuevos)
    } catch (error) {
      console.warn("No se pudo leer la lista de redes guardadas:", error)
    }
  }

  // Solo procesamos señales de red mientras la vista WiFi está visible. Con QS
  // cerrado (qsView vuelve a "main") o en otra pestaña las ignoramos: antes cada
  // notify::connectivity lanzaba un pipeline nmcli|grep|cut aunque nadie mirara,
  // y una conexión dispara varias transiciones seguidas.
  const inWifiView = () => qsView.get() === "wifi"
  const nuevaOperacionWifi = () => ++revisionIntentoWifi
  const operacionWifiVigente = (revision: number) =>
    revision === revisionIntentoWifi && inWifiView() && quickSettingsVisible.get() && wifi.enabled
  const avisarSiOperacionVigente = (revision: number, mensaje: string) => {
    if (operacionWifiVigente(revision)) setWifiNotice(mensaje)
  }
  const actualizarPuntosAcceso = () => {
    try {
      setApsVar(wifi.get_access_points())
    } catch (error) {
      console.warn("No se pudo actualizar la lista de redes Wi-Fi:", error)
    }
  }
  const sincronizarWifi = (connecting = wifiState().connecting) => {
    setWifiState({ ssid: ssidConectado(), connecting })
  }
  let comprobacionEnCurso = false
  const comprobarConectividad = () => {
    if (comprobacionEnCurso) return
    comprobacionEnCurso = true
    execAsync(["nmcli", "networking", "connectivity", "check"])
      .catch(() => { })
      .finally(() => { comprobacionEnCurso = false })
  }

  // Entrega el secreto por la entrada estándar de nmcli. Así no aparece en argv
  // ni necesita interpolarse en una orden de shell.
  const conectarConContrasena = (ssid: string, contrasena: string) => new Promise<void>((resolve, reject) => {
    try {
      const banderas = Gio.SubprocessFlags.STDIN_PIPE
        | Gio.SubprocessFlags.STDOUT_PIPE
        | Gio.SubprocessFlags.STDERR_PIPE
      const proceso = Gio.Subprocess.new(
        ["timeout", "20", "nmcli", "--ask", "device", "wifi", "connect", ssid],
        banderas,
      )
      proceso.communicate_utf8_async(`${contrasena}\n`, null, (subproceso, resultado) => {
        try {
          const [, , stderr] = subproceso.communicate_utf8_finish(resultado)
          if (subproceso.get_successful()) resolve()
          else reject(new Error((stderr ?? "").trim() || "No se pudo activar la conexión Wi-Fi"))
        } catch (error) {
          reject(error)
        }
      })
    } catch (error) {
      reject(error)
    }
  })

  // Los perfiles 802.1X los crea el instalador/usuario en NetworkManager. No
  // usamos `device wifi connect` para estas redes: ese comando intenta la ruta
  // PSK y puede terminar mostrando un formulario de contraseña que no aplica.
  const perfilesEmpresarialesPara = (ssid: string) =>
    perfilesConSeguridadPara(ssid, ["wpa-eap", "wpa-eap-suite-b-192"])

  const conectarPerfilEmpresarial = async (ssid: string, revision: number): Promise<"connected" | "missing" | "ambiguous" | "failed" | "cancelled"> => {
    try {
      const perfiles = perfilesEmpresarialesPara(ssid)
      if (!operacionWifiVigente(revision)) return "cancelled"
      if (perfiles.length !== 1) {
        if (perfiles.length === 0) {
          avisarSiOperacionVigente(revision, `No hay un perfil empresarial configurado para ${ssid}. Ejecuta el instalador de esa red y vuelve a intentarlo.`)
          return "missing"
        }
        avisarSiOperacionVigente(revision, `Hay varios perfiles empresariales para ${ssid}. Revisa las conexiones guardadas en NetworkManager.`)
        return "ambiguous"
      }
      await execAsync(["timeout", "20", "nmcli", "connection", "up", "uuid", perfiles[0]])
      avisarSiOperacionVigente(revision, "")
      updateSaved()
      comprobarConectividad()
      return "connected"
    } catch (error) {
      console.error("WiFi Enterprise Connect Error:", error)
      avisarSiOperacionVigente(revision, `No se pudo consultar o activar el perfil empresarial de ${ssid}. Revisa la configuración, las credenciales y los certificados en NetworkManager.`)
      return "failed"
    }
  }

  const ciclo = crearCicloVida()
  ciclo.conectarSenales(wifi, ["notify::access-points"], () => { if (inWifiView()) actualizarPuntosAcceso() })
  ciclo.conectarSenales(wifi, ["notify::active-access-point"], () => {
    if (!inWifiView()) return
    actualizarPuntosAcceso()
  })
  let conectadaAnterior = estadoWifi.get().conectada
  onCleanup(estadoWifi.subscribe(() => {
    const conectada = estadoWifi.get().conectada
    const antes = conectadaAnterior
    conectadaAnterior = conectada
    if (!inWifiView()) return
    if (wifiState.get().ssid !== ssidConectado()) sincronizarWifi()
    if (conectada && !antes) comprobarConectividad()
  }))
  ciclo.conectarSenales(wifi, ["notify::enabled"], () => {
    if (!inWifiView()) return
    sincronizarWifi(wifi.enabled ? wifiState().connecting : null)
    if (!wifi.enabled) {
      nuevaOperacionWifi()
      setPasswordTarget(null)
      setPasswordStr("")
      setPasswordError(false)
      setWifiNotice("")
    }
  })
  ciclo.conectarSenales(network, ["notify::connectivity"], () => {
    if (!inWifiView()) return
    sincronizarWifi()
    updateSaved()
  })

  // NM rechaza rescans muy seguidos (~10s). El escaneo automático al abrir la vista
  // respeta ese margen; el botón manual fuerza el intento.
  let lastScan = 0
  const rescan = (force = false) => {
    if (scanning.get()) return
    if (!wifi.enabled) return   // radio apagada: escanear es imposible y nmcli falla
    const now = Date.now()
    if (!force && now - lastScan < 10000) {
      actualizarPuntosAcceso()
      updateSaved()
      return
    }
    lastScan = now
    setScanning(true)
    execAsync(["nmcli", "device", "wifi", "rescan"]).catch((error) => {
      console.error("WiFi Rescan Error:", error)
    }).finally(() => {
      setTimeout(() => setScanning(false), 2000)
      updateSaved()
      actualizarPuntosAcceso()
    })
  }

  // Al entrar en la vista WiFi: refresco inmediato desde la caché de NM + lista de
  // guardadas + escaneo activo (throttled). Reemplaza el rescan que hacía onWifiClick
  // y el `nmcli device wifi list` de arranque por monitor; ahora todo es perezoso.
  onCleanup(qsView.subscribe(() => {
    if (qsView.get() !== "wifi") {
      nuevaOperacionWifi()
      // Al salir de la vista se descarta el intento de contraseña a medias: el
      // menú no se desmonta (solo se oculta con `visible`), así que sin esto el
      // formulario seguía ahí al volver a entrar.
      setPasswordTarget(null)
      setPasswordStr("")
      setPasswordError(false)
      setWifiNotice("")
      return
    }
    actualizarPuntosAcceso()
    refrescarEstadoWifi()
    sincronizarWifi()
    updateSaved()
    // Con la radio apagada no tiene sentido escanear ni sondear conectividad:
    // ambos nmcli fallarían/serían inútiles. La lista de guardadas (updateSaved)
    // sí se muestra para poder reconectar al reactivar el WiFi.
    if (wifi.enabled) {
      rescan()
      // Fuerza a NM a re-evaluar la conectividad ahora (en vez de esperar su chequeo
      // periódico de ~5 min). Así, si el usuario acaba de iniciar sesión en el portal,
      // el estado portal→full se limpia al instante tanto aquí como en el glifo del bar.
      comprobarConectividad()
    }
  }))
  onCleanup(quickSettingsVisible.subscribe(() => {
    if (quickSettingsVisible.get()) return
    nuevaOperacionWifi()
    setPasswordTarget(null)
    setPasswordStr("")
    setPasswordError(false)
    setWifiNotice("")
  }))

  const wifiEnabled = createBinding(wifi, "enabled")
  const searchEntry = new Gtk.Entry()
  searchEntry.set_width_chars(1)
  searchEntry.set_max_width_chars(1)
  searchEntry.set_css_classes(["qs-wifi-search-entry"])
  searchEntry.set_placeholder_text("Buscar redes")
  searchEntry.set_hexpand(true)
  searchEntry.set_text(search())
  searchEntry.connect("changed", () => setSearch(searchEntry.text))

  // El formulario de contraseña vive FIJO entre la cabecera y la lista, NO dentro
  // del <For>. Metido en la lista, cada refresco de APs (el rescan manual, pero
  // sobre todo los notify::access-points que NM emite solo al fluctuar la señal)
  // reconstruía el Gtk.Entry: al re-pedir el foco por código GTK selecciona todo
  // el texto (gtk-entry-select-on-focus), y el reordenado de la lista además lo
  // desplazaba de sitio. Fijo y construido una sola vez —solo se rehace si cambia
  // `passwordTarget`, nunca al teclear— el campo queda quieto y sin reselección.
  const connectWithPassword = () => {
    const ssid = passwordTarget()
    if (!ssid || !wifi.enabled || conexionWifiEnCurso) return
    const pass = passwordStr()
    if (!pass) return
    const revision = nuevaOperacionWifi()
    conexionWifiEnCurso = true
    setWifiState({ ...wifiState(), connecting: ssid })
    setPasswordTarget(null)
    setPasswordError(false)
    const intento = conectarConContrasena(ssid, pass)
    setPasswordStr("")
    intento
      .then(() => {
        updateSaved()
        comprobarConectividad()
      })
      .catch(e => {
        console.error("WiFi Connect Error:", e)
        if (operacionWifiVigente(revision)) {
          setPasswordError(true)
          setPasswordTarget(ssid)
        }
      })
      .finally(() => {
        conexionWifiEnCurso = false
        sincronizarWifi(null)
      })
  }

  const cerrarPassword = () => {
    setPasswordTarget(null)
    setPasswordStr("")
    setPasswordError(false)
  }

  const formularioPassword = (target: string) => (
    <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["qs-wifi-item", "password-prompt"]} spacing={6}>
      <label
        label={passwordError((err) => err
          ? `No se pudo conectar a ${target}. Comprueba la contraseña, la señal o la configuración e inténtalo de nuevo.`
          : `Contraseña para ${target}`)}
        halign={Gtk.Align.FILL}
        wrap
        wrapMode={Pango.WrapMode.WORD_CHAR}
        maxWidthChars={1}
        hexpand
        xalign={0}
        cssClasses={passwordError((err) => err
          ? ["qs-wifi-password-label", "error"]
          : ["qs-wifi-password-label"])}
      />
      <box spacing={6}>
        <Gtk.Entry
          $={(self: Gtk.Entry) => {
            // grab_focus() en el `$` es prematuro: el widget todavía no está
            // insertado, así que no toma el foco. Se pide en un idle, ya montado.
            // set_position(-1) deshace la selección total que GTK hace al enfocar
            // por código, dejando el cursor al final.
            GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
              if (self.get_root()) {
                self.grab_focus()
                self.set_position(-1)
              }
              return GLib.SOURCE_REMOVE
            })
          }}
          placeholderText="Escribe y presiona Enter"
          visibility={false}
          widthChars={1}
          maxWidthChars={1}
          hexpand
          text={passwordStr.get()}
          onChanged={(self) => setPasswordStr(self.text)}
          onActivate={connectWithPassword}
        />
        <button cssClasses={["qs-icon-btn"]} onClicked={connectWithPassword}>
          <label label="󰄬" />
        </button>
        <button cssClasses={["qs-icon-btn"]} onClicked={cerrarPassword}>
          <label label="󰅖" />
        </button>
      </box>
    </box>
  )

  return (
    <box cssClasses={["qs-wifi-menu"]} orientation={Gtk.Orientation.VERTICAL} spacing={8}>
      <Gtk.EventControllerKey
        onKeyPressed={(self, keyval, _keycode, state) => {
          // Con el formulario de contraseña abierto, las pulsaciones van a ese
          // campo, no al buscador de redes (si no, escribir la contraseña
          // filtraba la lista y el foco saltaba al buscador).
          if (passwordTarget()) return false
          return handleSearchSectionKey(self, searchEntry, keyval, state)
        }}
      />
      <QsMenuHeader title="Wi-Fi" onBack={onBack} titleHexpand={false}>
        <box cssClasses={["qs-wifi-search"]} spacing={0} hexpand valign={Gtk.Align.CENTER}>
          {searchEntry}
        </box>
        <button
          cssClasses={["qs-icon-btn"]}
          onClicked={abrirEditorConexiones}
        ><label cssClasses={["qs-glifo-ajustes"]} label="󰒓" /></button>
        <button
          cssClasses={scanning((s) => s ? ["qs-icon-btn", "scanning"] : ["qs-icon-btn"])}
          onClicked={() => rescan(true)}
        ><label label="󰑐" /></button>
        <Interruptor
          activo={wifiEnabled}
          alAlternar={() => execAsync(["nmcli", "radio", "wifi", wifi.enabled ? "off" : "on"])
            .catch((error) => console.error("WiFi Radio Error:", error))}
        />
      </QsMenuHeader>

      {/* La <box> NO es decorativa: un <With> cuyo valor cambia DESPUÉS de construirse
          añade su hijo con `append`, o sea AL FINAL del contenedor. Colgado a pelo de
          `qs-wifi-menu`, el formulario acababa debajo de la lista en vez de aquí.
          Dentro de su propia caja es el único hijo y el final es su sitio. El caso
          cerrado devuelve `<box />` y no `false` (ver la sección de `<With>` en
          ags/modulos/ajustes/CLAUDE.md: sin hijo, el scope anterior no se dispone). */}
      <box orientation={Gtk.Orientation.VERTICAL} visible={passwordTarget((t) => !!t)}>
        <With value={passwordTarget}>
          {(target: string | null) => target ? formularioPassword(target) : <box />}
        </With>
      </box>
      <label
        label={wifiNotice}
        visible={wifiNotice((notice) => !!notice)}
        wrap
        wrapMode={Pango.WrapMode.WORD_CHAR}
        maxWidthChars={1}
        hexpand
        halign={Gtk.Align.FILL}
        xalign={0}
        cssClasses={["qs-wifi-password-label", "error"]}
      />

      <ListaDesplazableQs>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={2}>
          <Gtk.GestureClick onPressed={() => setInfoSsid(null)} />
          {/* Ethernet conectado va ARRIBA, antes de la Wi-Fi conectada: es la ruta
              por cable y la que NM prefiere cuando hay las dos. */}
          <For each={createComputed(() => {
            const consulta = search().trim().toLowerCase()
            const e = estadoEthernet()
            return e.redHabilitada
              ? e.conectadas.filter((c) => !consulta || c.nombre.toLowerCase().includes(consulta))
              : []
          })}>
            {(conexion) => <FilaEthernetQs conexion={conexion} />}
          </For>
          <AvisoListaQs label="El Wi-Fi está desactivado" visible={wifiEnabled((activo) => !activo)} />
          <For each={() => wifiEnabled()
            ? puntosAccesoVisibles(apsVar(), wifiState.get().ssid, wifi.activeAccessPoint ?? null, search())
            : []}>
            {(ap: any) => {
              const isSecure = ap.flags > 0 || ap.wpaFlags > 0 || ap.rsnFlags > 0

              const secType = tipoSeguridad(ap.flags, ap.wpaFlags, ap.rsnFlags)

              // Barras de señal REACTIVAS. Antes eran `each={() => …ap.strength}`:
              // una función suelta no es un accessor, `For` la evalúa una vez y
              // `ap.strength` (propiedad GObject) no se rastrea, así que la fila
              // conservaba la intensidad del momento en que se creó —0 barras si
              // nació con el AP recién visto— aunque la red siguiera conectada.
              // La fila conectada lee la MISMA fuente que el tile
              // (`estadoWifi`, libnm directo); el resto, su propio AP.
              const intensidadFila = createComputed(
                [wifiState, estadoWifi, createBinding(ap, "strength")],
                (s, estado, intensidad) => s.ssid === ap.ssid && estado.conectada ? estado.intensidad : (intensidad ?? 0),
              )

              // Conectando / velocidad / portal / «WPA2 · Guardada». Depende de `wifiState` (conexión y
              // lista de guardadas) y de `netSpeed`: leer uno con `.get()` dejaba la fila vieja hasta
              // que el otro emitiera.
              const subtituloFila = createComputed([wifiState, netSpeed, savedSsids], (s, ns, guardadas) => {
                if (s.connecting === ap.ssid) return "Conectando..."
                if (s.ssid === ap.ssid) {
                  if (network.connectivity === AstalNetwork.Connectivity.PORTAL) return "󰀦 Autenticación necesaria"
                  return `󰇚${ns.down} 󰕒${ns.up}`
                }
                return isSecure && guardadas.includes(ap.ssid) ? `${secType} · Guardada` : secType
              })

              const alternarFicha = () => setInfoSsid(infoSsid() === ap.ssid ? null : ap.ssid)

              return (
                <box orientation={Gtk.Orientation.VERTICAL} spacing={0}>
                  <button
                    hexpand
                    cssClasses={createComputed([wifiState, infoSsid, savedSsids], (s, fichaAbierta, guardadas) => {
                    const active = s.ssid === ap.ssid
                    const isPortal = active && network.connectivity === AstalNetwork.Connectivity.PORTAL
                    const isKnown = !active && guardadas.includes(ap.ssid) && isSecure
                    // `abierta`: con la ficha desplegada debajo, la fila pierde las esquinas de abajo para fundirse con ella.
                    return ["qs-wifi-item", active ? "active" : "", isPortal ? "portal" : "", isKnown ? "known" : "", fichaAbierta === ap.ssid ? "abierta" : ""].filter(Boolean)
                  })}
                  onClicked={() => {
                    if (wifiState().ssid === ap.ssid) {
                      if (network.connectivity === AstalNetwork.Connectivity.PORTAL) {
                        execAsync("xdg-open http://nmcheck.gnome.org/check_network_status.txt")
                          .catch((error) => console.error("No se pudo abrir la página de estado de red:", error))
                      }
                      return
                    }
                    if (!wifi.enabled || conexionWifiEnCurso) return
                    const revision = nuevaOperacionWifi()
                    conexionWifiEnCurso = true
                    setWifiNotice("")
                    setPasswordTarget(null)
                    setPasswordStr("")
                    setPasswordError(false)
                    setWifiState({ ...wifiState(), connecting: ap.ssid })
                    const flagsSeguridad = (ap.wpaFlags ?? 0) | (ap.rsnFlags ?? 0)
                    // Suite-B-192 (0x2000) puede anunciarse separado del bit 802.1X (0x200).
                    const admiteEap = (flagsSeguridad & (0x200 | 0x2000)) !== 0
                    const admitePsk = (flagsSeguridad & 0x100) !== 0
                    const admiteSae = (flagsSeguridad & 0x400) !== 0
                    const tieneMetodoClave = (flagsSeguridad & (0x100 | 0x200 | 0x400 | 0x800 | 0x1000 | 0x2000)) !== 0
                    const admiteWep = ((ap.flags ?? 0) & 0x1) !== 0 && !tieneMetodoClave
                    // Allowlist de métodos con secreto: OWE/OWE-TM por sí solos no lo requieren.
                    const admiteCredencial = admitePsk || admiteSae || admiteWep
                    let usoRutaPersonal = !admiteEap
                    const intento = admiteEap
                      ? conectarPerfilEmpresarial(ap.ssid, revision).then(async (resultado) => {
                        // Solo se usa autenticación personal si no existe perfil
                        // EAP. Un perfil empresarial existente conserva prioridad.
                        if (admiteCredencial && resultado === "missing") {
                          if (!operacionWifiVigente(revision)) return
                          usoRutaPersonal = true
                          setWifiNotice("")
                          await execAsync(["timeout", "15", "nmcli", "device", "wifi", "connect", ap.ssid])
                          comprobarConectividad()
                        }
                      })
                      : execAsync(["timeout", "15", "nmcli", "device", "wifi", "connect", ap.ssid])
                    intento
                      .then(() => {
                        if (!admiteEap) comprobarConectividad()
                      })
                      .catch(e => {
                        const detalle = e instanceof Error ? e.message : String(e)
                        const faltaSecreto = /Secrets were required, but not provided|Se necesitan secretos, pero no se han proporcionado/i.test(detalle)
                          || (/802-11-wireless-security\.psk/i.test(detalle)
                            && /--ask/i.test(detalle)
                            && /not (?:given|provided)|no se (?:indica|ha proporcionado|proporciona)/i.test(detalle))
                        if (faltaSecreto) {
                          console.warn("Wi-Fi requiere una contraseña; se mostrará el formulario.")
                        } else {
                          console.error("WiFi Connect Error:", e)
                        }
                        if (operacionWifiVigente(revision) && admiteCredencial && usoRutaPersonal) {
                          setPasswordStr("")
                          setPasswordError(false)
                          setPasswordTarget(ap.ssid)
                        }
                      })
                      .finally(() => {
                        conexionWifiEnCurso = false
                        sincronizarWifi(null)
                      })
                  }}
                >
                  <Gtk.GestureClick
                    button={Gdk.BUTTON_SECONDARY}
                    onPressed={alternarFicha}
                  />
                  <box spacing={8}>
                    <QsRowLabel
                      icon={
                        <BarrasSenalWifi cssClasses={["qs-wifi-icon", "qs-wifi-signal"]} intensidad={intensidadFila} />
                      }
                      title={ap.ssid}
                      subtitle={
                        <TextoAcotadoQs label={subtituloFila} cssClasses={["qs-wifi-sec"]} />
                      }
                    />
                    <label
                      halign={Gtk.Align.END}
                      label={wifiState((s) => {
                        const active = s.ssid === ap.ssid
                        if (active && network.connectivity === AstalNetwork.Connectivity.PORTAL) return "󰅍"
                        if (isSecure && !active) return "󰌾"
                        return ""
                      })}
                      cssClasses={wifiState((s) => {
                        const active = s.ssid === ap.ssid
                        if (active && network.connectivity === AstalNetwork.Connectivity.PORTAL) return ["qs-wifi-portal-icon"]
                        if (isSecure && !active) return ["qs-wifi-lock"]
                        return []
                      })}
                      visible={wifiState((s) => {
                        const active = s.ssid === ap.ssid
                        return (active && network.connectivity === AstalNetwork.Connectivity.PORTAL) || (isSecure && !active)
                      })}
                    />
                  </box>
                </button>
                <revealer
                  revealChild={infoSsid((s) => s === ap.ssid)}
                  transitionType={Gtk.RevealerTransitionType.SLIDE_DOWN}
                  transitionDuration={200}
                >
                  <FichaWifiQs ap={ap} seguridad={secType} />
                </revealer>
              </box>
            )
            }}
          </For>
        </box>
      </ListaDesplazableQs>
    </box>
  )
}

// ── Main Window ───────────────────────────────────────────────────────────────

export default function QuickSettings(gdkmonitor: Gdk.Monitor) {
  const { TOP, RIGHT } = Astal.WindowAnchor
  const PANEL_TOTAL_WIDTH = 350
  const PANEL_PANEL_WIDTH = 330
  const PANEL_TOP = 37
  // Techo de seguridad del arranque de la entrada. El reloj de frames sólo corre mientras
  // la superficie está mapeada, así que si no llegara ningún tick con allocación la
  // entrada debe arrancar igual: quedarse en `qs-preparing` es quedarse en opacity 0, o
  // sea un panel abierto e invisible. Fail-open, como en NotificationPanel y Orion.
  const PANEL_PREPARE_CAP_MS = 120
  const PANEL_ENTER_MS = 280
  // La salida vertical necesita cruzar el borde con suficiente antelación para
  // que el último muestreo visible no sea una franja del pie. Se calcula sobre
  // la altura real porque las vistas internas de QS no miden todas lo mismo.
  const PANEL_EXIT_CLEARANCE_RATIO = 0.2
  // Tiempo mínimo en el reloj de fotogramas antes de desmapear. La salida CSS
  // dura 220 ms; después se exige además un frame final ya fuera de pantalla.
  const PANEL_EXIT_MS = 280

  let qsPanelRef: any = null
  let qsAnimationRef: any = null
  let qsWindowRef: any = null
  const [qsRendered, setQsRendered] = createState(quickSettingsVisible.get())
  // Pedir foco ON_DEMAND al mapear el layer-surface hace que Hyprland deje el
  // puntero asociado a la superficie nueva hasta el siguiente motion. Si el
  // ratón sigue sobre el botón del bar, el clic para cerrar se pierde. El panel
  // empieza sin foco y solo lo solicita cuando el puntero entra de verdad en él;
  // así los Entry y Escape siguen funcionando al interactuar con su contenido.
  const [qsKeyboardActive, setQsKeyboardActive] = createState(false)
  const [qsExitCss, setQsExitCss] = createState(".qs-wrapper {}")
  let enterTickId: number | null = null
  let enterCapTimer: number | null = null
  let entrancePending = false
  let entranceGuardTimer: number | null = null
  let exitTickId: number | null = null
  let hoverCloseTimer: number | null = null
  let entranceActive = false
  // Recorte de la región de entrada; se asigna tras construir la ventana. Debe re-ejecutarse al
  // terminar la animación de entrada (el transform de deslizamiento falsea la medida mientras corre).
  let reclipInput: ((inmediato?: boolean) => void) | null = null
  // Relevo con el panel de notificaciones (`estado/relevoPaneles.ts`): la entrada avisa
  // de cuándo termina su preparación y la salida espera a la del panel que llega.
  let listoPreparacion: (() => void) | null = null
  let cancelarSalidaDiferida: (() => void) | null = null

  function cancelExitWait(): void {
    if (exitTickId === null || !qsAnimationRef) return
    qsAnimationRef.remove_tick_callback(exitTickId)
    exitTickId = null
  }

  function finishExit(): void {
    setQsRendered(false)
    exitTickId = null
    // Reiniciar el contenido solo después de que `visible=false` se haya
    // aplicado; hacerlo antes podía redimensionar el panel aún visible.
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      if (!quickSettingsVisible.get() && !qsRendered.get()) {
        setQsView("main")
        setInfoSsid(null)
      }
      return GLib.SOURCE_REMOVE
    })
  }

  function cancelHoverClose(): void {
    if (hoverCloseTimer === null) return
    GLib.source_remove(hoverCloseTimer)
    hoverCloseTimer = null
  }

  function pointerIsOverQuickSettings(): boolean {
    try {
      const surface = qsWindowRef?.get_surface()
      const pointer = qsWindowRef?.get_display()?.get_default_seat()?.get_pointer()
      if (!surface || !pointer) return false
      const [inside] = surface.get_device_position(pointer)
      return inside
    } catch (_) {
      return false
    }
  }

  function handlePointerEnter(): void {
    cancelHoverClose()
    setQsKeyboardActive(true)
  }

  function handlePointerLeave(): void {
    cancelHoverClose()
    if (entranceActive || !quickSettingsVisible.get()) return
    hoverCloseTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
      hoverCloseTimer = null
      if (quickSettingsVisible.get() && !pointerIsOverQuickSettings()) closeAllPanels()
      return GLib.SOURCE_REMOVE
    })
  }

  // Para quien va pegado al borde inferior del panel (la mascota).
  const { movimiento, fijarMovimiento } = obtenerMovimientoQuickSettings(gdkmonitor)

  /** Suelta el tick y el techo de la preparación, ganen o pierdan. */
  function cancelPrepare(): void {
    if (enterTickId !== null) {
      qsAnimationRef?.remove_tick_callback(enterTickId)
      enterTickId = null
    }
    if (enterCapTimer !== null) {
      GLib.source_remove(enterCapTimer)
      enterCapTimer = null
    }
    listoPreparacion?.()
    listoPreparacion = null
  }

  /** Arranca el deslizamiento visible. Idempotente: la gana el tick o el techo, no ambos. */
  function startEntrance(): void {
    if (!entrancePending) return
    entrancePending = false
    cancelPrepare()
    // Región completa mientras dura la entrada; la silueta real la fija el reclip
    // del guard de abajo. Medir aquí NO vale: `qs-preparing` ya trae su propio
    // `translateY(-220px)` (no solo la clase de la animación), y GTK4 pliega el
    // transform de CSS en la asignación, así que `compute_bounds()` devolvía el
    // panel 220 px más arriba — la región caía fuera de la superficie por arriba y
    // los 220 px inferiores del panel se quedaban sordos al ratón hasta el reclip.
    reclipInput?.(true)
    qsAnimationRef?.remove_css_class("qs-preparing")
    qsAnimationRef?.add_css_class("qs-entering")
    fijarMovimiento({
      tipo: "entrada",
      alto: qsWindowRef?.get_surface?.()?.get_height?.() || qsWindowRef?.get_height?.() || 0,
      inicioUs: GLib.get_monotonic_time(),
    })
    entranceGuardTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PANEL_ENTER_MS, () => {
      entranceActive = false
      entranceGuardTimer = null
      // El transform ya está en identidad: re-medir la región de entrada, que
      // se había calculado desplazada mientras el panel se deslizaba.
      reclipInput?.()
      return GLib.SOURCE_REMOVE
    })
  }

  function beginEntrance(): void {
    entrancePending = false
    cancelPrepare()
    if (entranceGuardTimer !== null) { GLib.source_remove(entranceGuardTimer); entranceGuardTimer = null }
    cancelarSalidaDiferida?.()
    cancelarSalidaDiferida = null
    listoPreparacion = iniciarPreparacion()
    entranceActive = true
    // Quitar la animación de salida dinámica mientras la ventana aún está oculta.
    setQsExitCss(".qs-wrapper {}")
    qsAnimationRef?.remove_css_class("qs-entering")
    qsAnimationRef?.add_css_class("qs-preparing")
    setQsRendered(true)
    entrancePending = true

    // La animación arranca cuando GTK dice que ya ha medido y pintado, NO a un plazo fijo
    // (eran 32 ms apostados a ciegas). Aquí el tirón no se notaba —el panel es pequeño y
    // su árbol cabe de sobra en dos fotogramas—, pero el plazo fijo sigue siendo una
    // apuesta: basta un arranque con la caché fría, un monitor a 60 Hz o un frame perdido
    // para que la entrada empiece con el layout a medias. Mismo remedio que en
    // NotificationPanel y Orion; el reloj de frames ya sabe cuándo ha terminado.
    let framesSeen = 0
    enterTickId = qsAnimationRef?.add_tick_callback((widget: any) => {
      if (!entrancePending) return false
      // El tick corre en la fase de ACTUALIZACIÓN, antes de pintar, y los primeros pueden
      // llegar sin allocación. Se espera a tener altura real (ya medido) y a un frame más:
      // ese es el primero con el panel preparado ya pintado.
      if ((widget.get_height?.() ?? 0) <= 0) return true
      if (++framesSeen < 2) return true
      enterTickId = null   // ya nos vamos: que cancelPrepare no lo quite dos veces
      startEntrance()
      return false
    }) ?? null

    enterCapTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PANEL_PREPARE_CAP_MS, () => {
      enterCapTimer = null
      startEntrance()
      return GLib.SOURCE_REMOVE
    })
  }

  // Mantener la ventana mapeada durante la salida permite completar el recorrido
  // hacia arriba antes de ocultarla realmente.
  onCleanup(quickSettingsVisible.subscribe(() => {
    cancelHoverClose()
    if (quickSettingsVisible.get()) {
      setQsKeyboardActive(false)
      cancelExitWait()
      beginEntrance()
      return
    }

    setQsKeyboardActive(false)
    entrancePending = false
    cancelPrepare()
    if (entranceGuardTimer !== null) {
      GLib.source_remove(entranceGuardTimer)
      entranceGuardTimer = null
    }
    entranceActive = false
    // La salida arranca cuando el panel que llega (si llega alguno) ya se ha preparado:
    // ver `estado/relevoPaneles.ts`. Sin relevo, en el idle siguiente.
    cancelarSalidaDiferida?.()
    cancelarSalidaDiferida = trasPreparacion(() => {
      cancelarSalidaDiferida = null
      qsAnimationRef?.remove_css_class("qs-preparing")
      qsAnimationRef?.remove_css_class("qs-entering")
      // Medir la superficie completa (no solo el wrapper) y añadir holgura hace
      // que el borde inferior cruce el límite varios frames antes del final.
      const surfaceHeight = qsWindowRef?.get_surface?.()?.get_height?.() ?? 0
      const windowHeight = qsWindowRef?.get_height?.() ?? 0
      const wrapperHeight = qsAnimationRef?.get_height?.() ?? 0
      const exitBaseHeight = Math.max(1, Math.ceil(Math.max(
        surfaceHeight,
        windowHeight,
        wrapperHeight,
      )))
      const exitDistance = Math.ceil(exitBaseHeight * (1 + PANEL_EXIT_CLEARANCE_RATIO))
      setQsExitCss(`
        @keyframes qs-panel-slide-out-dynamic {
          from { transform: translateY(0); }
          to { transform: translateY(-${exitDistance}px); }
        }
        .qs-wrapper {
          animation: qs-panel-slide-out-dynamic 220ms cubic-bezier(0.4, 0, 1, 1) forwards;
        }
      `)
      fijarMovimiento({ tipo: "salida", alto: exitBaseHeight, inicioUs: GLib.get_monotonic_time() })
      cancelExitWait()
      let firstFrameUs: number | null = null
      let finalFramePresented = false
      exitTickId = qsAnimationRef.add_tick_callback((_widget: any, frameClock: any) => {
        const nowUs = frameClock.get_frame_time()
        if (firstFrameUs === null) firstFrameUs = nowUs
        const elapsedMs = (nowUs - firstFrameUs) / 1000
        if (elapsedMs < PANEL_EXIT_MS) return true

        // Este tick dibujará el estado final. Esperar al siguiente garantiza que
        // ese frame llegó al compositor antes de ocultar la superficie.
        if (!finalFramePresented) {
          finalFramePresented = true
          return true
        }

        finishExit()
        return false
      })
    })
  }))
  // El monitor puede irse a mitad de una entrada o de una salida.
  onCleanup(() => {
    cancelHoverClose()
    cancelExitWait()
    cancelPrepare()
    cancelarSalidaDiferida?.()
    if (entranceGuardTimer !== null) GLib.source_remove(entranceGuardTimer)
  })

  const result = <window
    name="quick-settings"
    namespace="quick-settings"
    visible={qsRendered}
    gdkmonitor={gdkmonitor}
    layer={Astal.Layer.TOP}
    exclusivity={Astal.Exclusivity.NORMAL}
    keymode={qsKeyboardActive((active) =>
      active ? Astal.Keymode.ON_DEMAND : Astal.Keymode.NONE)}
    anchor={TOP | RIGHT}
    application={app}
    widthRequest={PANEL_TOTAL_WIDTH}
    // La zona exclusiva de la barra mide 38px. Igual que PANEL_TOP=37 cuando
    // flota, solapamos 1px al quedar fija para evitar una costura transparente.
    marginTop={barTopMargin(PANEL_TOP, -1)}
    marginRight={0}
    decorated={false}
    cssClasses={clasesFondoShell("qs-window")}
    $={(self: any) => { qsWindowRef = self }}
  >
      <Gtk.EventControllerKey
        onKeyPressed={(_self, keyval) => {
          if (keyval === Gdk.KEY_Escape) {
            if (qsView.get() !== "main") {
              setQsView("main")
            } else {
              closeAllPanels()
            }
            return true
          }
          return false
        }}
      />
      <box
        cssClasses={["qs-wrapper"]}
        css={qsExitCss}
        orientation={Gtk.Orientation.HORIZONTAL}
        spacing={0}
        $={(self: any) => {
          qsAnimationRef = self
          if (quickSettingsVisible.get()) beginEntrance()
        }}
      >
      <box cssClasses={["qs-bar-connector"]} valign={Gtk.Align.START} />
      {/* Los 330 px de contenido y los 20 px de padding conservan el ancho
          de diseño. widthRequest y min-width por sí solos solo fijan mínimos. */}
      <ContenedorAnchoQs ancho={PANEL_PANEL_WIDTH + 20}>
      <box
        cssClasses={["qs-panel"]}
        orientation={Gtk.Orientation.VERTICAL}
        spacing={3}
        overflow={Gtk.Overflow.HIDDEN}
        widthRequest={PANEL_PANEL_WIDTH}
        $={(self: any) => {
          qsPanelRef = self
        }}
      >
        <Gtk.EventControllerMotion
          onEnter={handlePointerEnter}
          onLeave={handlePointerLeave}
        />
        <box orientation={Gtk.Orientation.VERTICAL} spacing={3} visible={qsView((v) => v === "main")}>
          <QsHeader />
          <QsTiles
            onWifiClick={() => setQsView("wifi")}
            onBluetoothClick={() => setQsView("bluetooth")}
            onDisplayClick={() => setQsView("display")}
            onAudioClick={() => setQsView("audio")}
            onMicClick={() => setQsView("mic")}
            onCamaraClick={() => setQsView("camara")}
          />
          <QsMedia />
          <QsFooter />
        </box>

        <box orientation={Gtk.Orientation.VERTICAL} visible={qsView((v) => v === "wifi")}>
          <QsWifiMenu onBack={() => setQsView("main")} />
        </box>

        <box
          orientation={Gtk.Orientation.VERTICAL}
          visible={qsView((v) => v === "display")}
          widthRequest={PANEL_PANEL_WIDTH - 10}
          hexpand
        >
          <QsDisplayMenu onBack={() => setQsView("main")} />
        </box>

        <box orientation={Gtk.Orientation.VERTICAL} visible={qsView((v) => v === "bluetooth")}>
          <QsBluetoothMenu onBack={() => setQsView("main")} />
        </box>

        <box orientation={Gtk.Orientation.VERTICAL} visible={qsView((v) => v === "audio")}>
          <QsAudioMenu kind="speaker" onBack={() => setQsView("main")} />
        </box>

        <box orientation={Gtk.Orientation.VERTICAL} visible={qsView((v) => v === "mic")}>
          <QsAudioMenu kind="mic" onBack={() => setQsView("main")} />
        </box>

        {/* Cámara. Se construye siempre (como el resto de submenús) pero no lee
            nada hasta que la vista está delante: los procesos de `v4l2-ctl` solo
            se lanzan con el panel abierto y en esta vista. */}
        <box
          orientation={Gtk.Orientation.VERTICAL}
          visible={qsView((v) => v === "camara")}
          widthRequest={PANEL_PANEL_WIDTH - 10}
          hexpand
        >
          <QsCamaraMenu onBack={() => setQsView("main")} />
        </box>
      </box>
      </ContenedorAnchoQs>
      </box>
    </window>

  // El alto cambia con la vista (Wi-Fi, Bluetooth, audio…) sin que el panel se
  // cierre. La superficie nace en `realize` y se va con él, y su señal también.
  qsWindowRef.connect("realize", () => {
    const superficie = qsWindowRef.get_surface()
    superficie?.connect("notify::height", () => {
      const actual = movimiento.get()
      const alto = superficie.get_height()
      if (actual?.tipo === "entrada" && alto > 0 && alto !== actual.alto) fijarMovimiento({ ...actual, alto })
    })
  })

  reclipInput = clipWindowInputToContent(result, qsPanelRef, {
    superficieCompletaMientras: () => entranceActive,
    // El panel cambia de alto sin que nadie avise al recorte: el formulario de
    // contraseña Wi-Fi, las fichas de info de cada red, los desplegables… Sin
    // esto la franja nueva de abajo se quedaba sin entrada y, al pasar el ratón
    // por ella, el panel se daba por abandonado y se cerraba.
    seguirAsignacion: true,
  })
  return result
}
