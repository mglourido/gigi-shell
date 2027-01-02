import app from "ags/gtk4/app"
import { Astal, Gtk, Gdk } from "ags/gtk4"
import { createState, createBinding, createComputed, onCleanup, With } from "ags"
import GLib from "gi://GLib"
import { iniciarPreparacion, trasPreparacion } from "../../estado/relevoPaneles"
import ProfileAvatar from "../ajustes/ProfileAvatar"
import TextoCentradoPorTinta from "../../componentes/TextoCentradoPorTinta"
import {
  barTopMargin,
  clasesFondoShell,
  formatClock,
  timeFormat,
  relojQsSegundos,
} from "../ajustes/preferences"
import { crearEspera } from "../../utilidades/espera.ts"
import { msHastaSiguienteTickAscendente } from "../../utilidades/intervalos.ts"
import AstalNotifd from "gi://AstalNotifd"
import { ticReloj } from "../../servicios/sistema/reloj"
import {
  quickSettingsVisible,
  closeAllPanels,
  alternarPanelNotificaciones,
  qsView,
  setQsView,
  setInfoSsid,
  openSettingsPanel,
} from "../../estado/shell"
import { obtenerMovimientoQuickSettings } from "../../estado/movimientoQuickSettings"
import { gamemodeAvailable, gamemodeActive, toggleGamemode } from "../../servicios/energia/gamemode"
import { forcePowerSave, setForcePowerSave } from "../../servicios/energia/powerState"
import { GLIFO_JUEGO as GAME_GLYPH } from "../../servicios/juegos/iconos"
import { clipWindowInputToContent } from "../../utilidades/inputRegion"
import TextoAcotadoQs from "./componentes/TextoAcotadoQs"
import ContenedorAnchoQs from "./componentes/ContenedorAnchoQs"
import QsCamaraMenu from "./QsCamaraMenu"
import QsAudioMenu from "./QsAudioMenu"
import QsMedia from "./QsMedia"
import QsWifiMenu from "./QsWifiMenu"
import QsBluetoothMenu from "./QsBluetoothMenu"
import QsDisplayMenu from "./QsDisplayMenu"
import { QsTiles } from "./QsTiles"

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

/** Un submenú que falle se vuelve a construir al reabrir el panel o entrar en él. */
function SeccionRecuperable({ nombre, vista, crear }: {
  nombre: string
  vista: string
  crear: () => any
}) {
  const [intento, fijarIntento] = createState(1)
  let fallo = false
  const reintentar = () => {
    if (fallo && quickSettingsVisible.get() && qsView.get() === vista) {
      fallo = false
      fijarIntento(intento.get() + 1)
    }
  }
  onCleanup(quickSettingsVisible.subscribe(reintentar))
  onCleanup(qsView.subscribe(reintentar))
  return (
    <With value={intento}>
      {() => {
        try {
          return crear()
        } catch (error) {
          fallo = true
          console.error(`[quicksettings] no se pudo abrir ${nombre}:`, error)
          return (
            <box orientation={Gtk.Orientation.VERTICAL}>
              <label label="No se pudo cargar esta sección." />
              <button onClicked={() => {
                fallo = false
                fijarIntento(intento.get() + 1)
              }}><label label="Reintentar" /></button>
              {vista !== "main" && <button onClicked={() => setQsView("main")}><label label="Volver" /></button>}
            </box>
          )
        }
      }}
    </With>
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
  const PANEL_EXIT_CAP_MS = 700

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
  let exitCapTimer: number | null = null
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
    const tick = exitTickId
    const techo = exitCapTimer
    exitTickId = null
    exitCapTimer = null
    try { if (tick !== null && qsAnimationRef) qsAnimationRef.remove_tick_callback(tick) }
    finally { if (techo !== null) GLib.source_remove(techo) }
  }

  function finishExit(): void {
    cancelExitWait()
    setQsRendered(false)
    // Reiniciar el contenido solo después de que `visible=false` se haya
    // aplicado; hacerlo antes podía redimensionar el panel aún visible.
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      protegerTransicion(() => {
        if (!quickSettingsVisible.get() && !qsRendered.get()) {
          setQsView("main")
          setInfoSsid(null)
        }
      })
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
    const tick = enterTickId
    const techo = enterCapTimer
    const listo = listoPreparacion
    enterTickId = null
    enterCapTimer = null
    listoPreparacion = null
    try { if (tick !== null) qsAnimationRef?.remove_tick_callback(tick) }
    finally {
      try { if (techo !== null) GLib.source_remove(techo) }
      finally { listo?.() }
    }
  }

  /** Una animación rota no deja el panel invisible ni el relevo bloqueado. */
  function protegerTransicion(accion: () => void): void {
    try {
      accion()
    } catch (error) {
      console.error("[quicksettings] transición fallida:", error)
      entrancePending = false
      entranceActive = false
      try { cancelPrepare() } catch (e) { console.error("[quicksettings] limpieza de entrada:", e) }
      try { cancelExitWait() } catch (e) { console.error("[quicksettings] limpieza de salida:", e) }
      try { cancelarSalidaDiferida?.() } catch (e) { console.error("[quicksettings] limpieza de relevo:", e) }
      cancelarSalidaDiferida = null
      if (entranceGuardTimer !== null) {
        try { GLib.source_remove(entranceGuardTimer) } catch (_) {}
        entranceGuardTimer = null
      }
      const intentar = (reparar: () => void) => {
        try { reparar() } catch (e) { console.error("[quicksettings] no se pudo recuperar el panel:", e) }
      }
      intentar(() => qsAnimationRef?.remove_css_class("qs-preparing"))
      intentar(() => qsAnimationRef?.remove_css_class("qs-entering"))
      intentar(() => setQsExitCss(".qs-wrapper {}"))
      intentar(() => setQsKeyboardActive(false))
      intentar(() => setQsRendered(quickSettingsVisible.get()))
      intentar(() => reclipInput?.())
    }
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
      protegerTransicion(() => reclipInput?.())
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
      try {
        if (!entrancePending) return false
        // El tick corre en la fase de ACTUALIZACIÓN, antes de pintar, y los primeros pueden
        // llegar sin allocación. Se espera a tener altura real (ya medido) y a un frame más:
        // ese es el primero con el panel preparado ya pintado.
        if ((widget.get_height?.() ?? 0) <= 0) return true
        if (++framesSeen < 2) return true
        enterTickId = null   // ya nos vamos: que cancelPrepare no lo quite dos veces
        protegerTransicion(startEntrance)
        return false
      } catch (error) {
        protegerTransicion(() => { throw error })
        return false
      }
    }) ?? null

    enterCapTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PANEL_PREPARE_CAP_MS, () => {
      enterCapTimer = null
      protegerTransicion(startEntrance)
      return GLib.SOURCE_REMOVE
    })
  }

  // Mantener la ventana mapeada durante la salida permite completar el recorrido
  // hacia arriba antes de ocultarla realmente.
  onCleanup(quickSettingsVisible.subscribe(() => protegerTransicion(() => {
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
    cancelarSalidaDiferida = trasPreparacion(() => protegerTransicion(() => {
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
        try {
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

          exitTickId = null
          finishExit()
          return false
        } catch (error) {
          protegerTransicion(() => { throw error })
          return false
        }
      })
      exitCapTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, PANEL_EXIT_CAP_MS, () => {
        exitCapTimer = null
        protegerTransicion(finishExit)
        return GLib.SOURCE_REMOVE
      })
    }))
  })))
  // El monitor puede irse a mitad de una entrada o de una salida.
  onCleanup(() => {
    for (const limpiar of [
      cancelHoverClose,
      cancelExitWait,
      cancelPrepare,
      () => cancelarSalidaDiferida?.(),
      () => { if (entranceGuardTimer !== null) GLib.source_remove(entranceGuardTimer) },
    ]) {
      try { limpiar() } catch (error) { console.error("[quicksettings] error al desmontar:", error) }
    }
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
          if (quickSettingsVisible.get()) protegerTransicion(beginEntrance)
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
          <SeccionRecuperable nombre="cabecera" vista="main" crear={() => <QsHeader />} />
          <SeccionRecuperable nombre="mosaicos" vista="main" crear={() => <QsTiles
            onWifiClick={() => setQsView("wifi")}
            onBluetoothClick={() => setQsView("bluetooth")}
            onDisplayClick={() => setQsView("display")}
            onAudioClick={() => setQsView("audio")}
            onMicClick={() => setQsView("mic")}
            onCamaraClick={() => setQsView("camara")}
          />} />
          <SeccionRecuperable nombre="reproductor" vista="main" crear={() => <QsMedia />} />
          <SeccionRecuperable nombre="pie" vista="main" crear={() => <QsFooter />} />
        </box>

        <box orientation={Gtk.Orientation.VERTICAL} visible={qsView((v) => v === "wifi")}>
          <SeccionRecuperable nombre="wifi" vista="wifi" crear={() => <QsWifiMenu onBack={() => setQsView("main")} />} />
        </box>

        <box
          orientation={Gtk.Orientation.VERTICAL}
          visible={qsView((v) => v === "display")}
          widthRequest={PANEL_PANEL_WIDTH - 10}
          hexpand
        >
          <SeccionRecuperable nombre="pantalla" vista="display" crear={() => <QsDisplayMenu onBack={() => setQsView("main")} />} />
        </box>

        <box orientation={Gtk.Orientation.VERTICAL} visible={qsView((v) => v === "bluetooth")}>
          <SeccionRecuperable nombre="bluetooth" vista="bluetooth" crear={() => <QsBluetoothMenu onBack={() => setQsView("main")} />} />
        </box>

        <box orientation={Gtk.Orientation.VERTICAL} visible={qsView((v) => v === "audio")}>
          <SeccionRecuperable nombre="audio" vista="audio" crear={() => <QsAudioMenu kind="speaker" onBack={() => setQsView("main")} />} />
        </box>

        <box orientation={Gtk.Orientation.VERTICAL} visible={qsView((v) => v === "mic")}>
          <SeccionRecuperable nombre="micrófono" vista="mic" crear={() => <QsAudioMenu kind="mic" onBack={() => setQsView("main")} />} />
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
          <SeccionRecuperable nombre="cámara" vista="camara" crear={() => <QsCamaraMenu onBack={() => setQsView("main")} />} />
        </box>
      </box>
      </ContenedorAnchoQs>
      </box>
    </window>

  // El alto cambia con la vista (Wi-Fi, Bluetooth, audio…) sin que el panel se
  // cierre. La superficie nace en `realize` y se va con él, y su señal también.
  try {
    qsWindowRef.connect("realize", () => {
      const superficie = qsWindowRef.get_surface()
      superficie?.connect("notify::height", () => {
        const actual = movimiento.get()
        const alto = superficie.get_height()
        if (actual?.tipo === "entrada" && alto > 0 && alto !== actual.alto) fijarMovimiento({ ...actual, alto })
      })
    })
  } catch (error) {
    console.error("[quicksettings] no se pudo observar el tamaño de la ventana:", error)
  }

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
