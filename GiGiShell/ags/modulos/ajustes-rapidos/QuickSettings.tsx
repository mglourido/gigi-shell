import app from "ags/gtk4/app"
import { Astal, Gtk, Gdk } from "ags/gtk4"
import { createState, createBinding, createComputed, onCleanup } from "ags"
import GLib from "gi://GLib"
import { netSpeed } from "./velocidadRedQs"
import BarrasSenalWifi from "./componentes/BarrasSenalWifi"
import { iniciarPreparacion, trasPreparacion } from "../../estado/relevoPaneles"
import ProfileAvatar from "../ajustes/ProfileAvatar"
import TextoCentradoPorTinta from "../../componentes/TextoCentradoPorTinta"
import { formatClock, timeFormat, relojQsSegundos } from "../ajustes/preferences"
import { crearEspera } from "../../utilidades/espera.ts"
import { msHastaSiguienteTickAscendente } from "../../utilidades/intervalos.ts"
import { porcentajeMic } from "../../servicios/multimedia/volumenMicrofono"
import { alternarSilencioPredeterminado, observarEstadoAudioPredeterminado, type EstadoAudioPredeterminado } from "../../servicios/multimedia/estadoAudioPredeterminado"
import AstalNetwork from "gi://AstalNetwork"
import AstalBluetooth from "gi://AstalBluetooth"
import AstalNotifd from "gi://AstalNotifd"
import { obtenerHyprland } from "../../servicios/escritorios/controlador"
import { nombreMonitorEnfocado } from "../../servicios/escritorios/monitor"
import { ticReloj } from "../../servicios/sistema/reloj"
import {
  quickSettingsVisible,
  alternarPanelNotificaciones,
  qsView,
  setQsView,
  openSettingsPanel,
} from "../../estado/shell"
import {
  fijarRadioWifi,
} from "../../servicios/red/accionesWifi"
import { obtenerMovimientoQuickSettings } from "../../estado/movimientoQuickSettings"
import { gamemodeAvailable, gamemodeActive, toggleGamemode } from "../../servicios/energia/gamemode"
import { forcePowerSave, setForcePowerSave } from "../../servicios/energia/powerState"
import { GLIFO_JUEGO as GAME_GLYPH } from "../../servicios/juegos/iconos"
import { clipWindowInputToContent } from "../../utilidades/inputRegion"
import { getBluetoothTileInfo } from "../../servicios/bluetooth/tileState"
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
import conMarcaEnPista from "../../componentes/conMarcaEnPista"
import { fijarEnergiaBluetooth } from "../../servicios/bluetooth/restauracion"
import { nightOn, toggleNightNow } from "../../servicios/pantalla/service"
import QsCamaraMenu from "./QsCamaraMenu"
import QsAudioMenu from "./QsAudioMenu"
import QsMedia from "./QsMedia"
import QsWifiMenu from "./QsWifiMenu"
import QsBluetoothMenu from "./QsBluetoothMenu"
import QsDisplayMenu from "./QsDisplayMenu"
export { QsDisplayMenu }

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
  // recorrido de suscriptores que las suscripciones de abajo, y a una que corra antes le daría la caché vieja.
  const segundosActivos = () => segundosForzados.get() ?? relojQsSegundos.get()
  const [time, setTime] = createState(formatClock(undefined, undefined, segundosActivos()))
  const [date, setDate] = createState(obtenerFecha())
  const notifs = createBinding(notifd, "notifications")
  const dnd = createBinding(notifd, "dontDisturb")

  // El tic global basta para los minutos. Los segundos se repintan con el panel abierto.
  const tickSegundos = crearEspera()
  const sincronizarReloj = () => {
    setTime(formatClock(undefined, timeFormat.get(), segundosActivos()))
    if (quickSettingsVisible.get() && segundosActivos()) {
      tickSegundos.programar(msHastaSiguienteTickAscendente(Date.now(), 1000), sincronizarReloj)
    } else {
      tickSegundos.cancelar()
    }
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
  onCleanup(tickSegundos.cancelar)
  sincronizarReloj()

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
  const hypr = obtenerHyprland()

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
  // Además se relee al ABRIR el panel, como el tile de red: `btInfoState` es una foto y, si se
  // pierde una emisión, el texto se queda en "Desactivado" con el interruptor del submenú encendido
  // (ese usa `createBinding` y se recompone solo). No se ha aislado qué emisión se pierde.
  onCleanup(quickSettingsVisible.subscribe(() => { if (quickSettingsVisible.get()) syncBtInfo() }))

  // Monitor enfocado por evento (`focused-monitor` de AstalHyprland), sin sondear `hyprctl`, y
  // releído al abrir por si se perdió una emisión con el panel cerrado.
  const leerMonitor = () => nombreMonitorEnfocado() || "Monitor"
  const [monitor, setMonitor] = createState(leerMonitor())
  const syncMonitor = () => setMonitor(leerMonitor())
  ciclo.conectarSenales(hypr, ["notify::focused-monitor"], syncMonitor)
  onCleanup(quickSettingsVisible.subscribe(() => { if (quickSettingsVisible.get()) syncMonitor() }))

  const [speaker, setSpeaker] = createState<EstadoAudioPredeterminado | null>(null)
  const [mic, setMic] = createState<EstadoAudioPredeterminado | null>(null)
  onCleanup(observarEstadoAudioPredeterminado("speaker", setSpeaker))
  onCleanup(observarEstadoAudioPredeterminado("mic", setMic))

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
          onRightClick={() => wifi && fijarRadioWifi(!wifi.enabled)
            .catch((error) => console.error("WiFi Radio Error:", error))}
        />
        <QsTile
          icon={speaker((s) => s ? volIcon(s.volumen, s.silenciado) : "󰕾")}
          label="Volumen"
          subtitle={speaker((s) => s ? `${Math.round(s.volumen * 100)}` : "—")}
          active={speaker((s) => !s?.silenciado)}
          onToggle={onAudioClick}
          onRightClick={() => alternarSilencioPredeterminado("speaker")}
        />
        <QsTile
          icon="󰍹"
          label="Pantalla"
          subtitle={monitor}
          active={nightOn}
          onToggle={onDisplayClick}
          onRightClick={toggleNightNow}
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
          icon={mic((m) => m?.silenciado ? "󰍭" : "󰍬")}
          label="Micrófono"
          // `porcentajeMic`, NO `v * 100`: la entrada tiene su propia escala (ver
          // `servicios/multimedia/volumenMicrofono.ts`). Con el crudo, esta
          // pastilla decía 40 mientras su propio submenú decía 100.
          subtitle={mic((m) => m ? `${porcentajeMic(m.volumen)}` : "—")}
          active={mic((m) => !m?.silenciado)}
          onToggle={onMicClick}
          onRightClick={() => alternarSilencioPredeterminado("mic")}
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


// ── Main Window ───────────────────────────────────────────────────────────────
