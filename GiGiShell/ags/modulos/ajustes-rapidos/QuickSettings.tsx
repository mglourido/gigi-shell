import app from "ags/gtk4/app"
import { Gtk, Gdk } from "ags/gtk4"
import { createState, createBinding, createComputed, onCleanup } from "ags"
import GLib from "gi://GLib"
import { iniciarPreparacion, trasPreparacion } from "../../estado/relevoPaneles"
import ProfileAvatar from "../ajustes/ProfileAvatar"
import TextoCentradoPorTinta from "../../componentes/TextoCentradoPorTinta"
import { formatClock, timeFormat, relojQsSegundos } from "../ajustes/preferences"
import { crearEspera } from "../../utilidades/espera.ts"
import { msHastaSiguienteTickAscendente } from "../../utilidades/intervalos.ts"
import AstalNotifd from "gi://AstalNotifd"
import { ticReloj } from "../../servicios/sistema/reloj"
import {
  quickSettingsVisible,
  alternarPanelNotificaciones,
  qsView,
  setQsView,
  openSettingsPanel,
} from "../../estado/shell"
import { obtenerMovimientoQuickSettings } from "../../estado/movimientoQuickSettings"
import { clipWindowInputToContent } from "../../utilidades/inputRegion"
import TextoAcotadoQs from "./componentes/TextoAcotadoQs"
import QsCamaraMenu from "./QsCamaraMenu"
import QsAudioMenu from "./QsAudioMenu"
import QsMedia from "./QsMedia"
import QsWifiMenu from "./QsWifiMenu"
import QsBluetoothMenu from "./QsBluetoothMenu"
import QsDisplayMenu from "./QsDisplayMenu"
import { QsTiles } from "./QsTiles"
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
