// Mascota decorativa: un camaleón que se pasea por debajo de la barra mientras
// el escritorio activo de esta salida no tenga clientes o no haya ninguno
// enfocado (estado/monitorActividad.ts). Vive en su PROPIA ventana layer-shell,
// pegada al borde inferior de la barra: así no necesita conocer ni esquivar
// ningún widget de Barra.tsx.
//
// Qué hace lo decide estado/comportamiento.ts y cómo se dibuja, LienzoLagarto.ts.
// Un clic lo cuelga (otro lo recoge), dos lo agachan y se puede arrastrar. La entrada de la
// ventana se recorta al cuerpo para que el resto de la franja deje pasar los clics.
//
// Notificaciones y Calendario lo empujan fuera de su hueco mientras estén
// abiertos. A Quick Settings se sube solo si al abrirse lo pilla debajo: pasea por
// su borde inferior hasta que se cierra, y vuelve a la barra. Si no, sigue en ella.
import app from "ags/gtk4/app"
import { Astal, Gdk, Gtk } from "ags/gtk4"
import { createComputed, createState, onCleanup } from "ags"
import GLib from "gi://GLib"
import { clipWindowInputToContent } from "../../utilidades/inputRegion"
import { obtenerControlVisibilidadBarra } from "../../estado/visibilidadBarra"
import { calendarVisible, quickSettingsVisible } from "../../estado/shell"
import { obtenerMovimientoQuickSettings } from "../../estado/movimientoQuickSettings"
import { notifPanelVisible } from "../notificaciones/store"
import { barTopMargin, lagartoBarraEnabled } from "../ajustes/preferences"
import { mascotaSuspended } from "../../servicios/energia/powerState"
import { topeFps } from "../../servicios/pantalla/fps"
import { suscribirActividadMascota } from "./estado/monitorActividad"
import {
  agarrar, avanzar, CELDAS_CUERPO, estadoInicial, estaColgado, pulsar, pulsarDoble, seDesplaza, soltar, type Duraciones, type Gesto,
} from "./estado/comportamiento"
import { ladoCelda, LienzoLagarto } from "./LienzoLagarto"
import medidas from "./assets/lagarto.json" with { type: "json" }
import {
  ANCHO_CALENDARIO, ANCHO_NOTIFICACIONES, ANCHO_QUICK_SETTINGS,
  empujeDesdeDerecha, empujeDesdeIzquierda, franjaQuickSettings, margenConQuickSettings,
  seSubeAQuickSettings, type Empuje,
} from "./estado/paneles"

// Alto mínimo de la barra (BAR_HEIGHT de modulos/barra/Barra.tsx), solo por si
// aún no se puede medir: el real lo decide su contenido y es algo mayor.
const ALTO_BARRA_MINIMO = 38
// Umbral (px) a partir del cual un gesto se considera arrastre y no clic.
const UMBRAL_ARRASTRE_PX = 8
// Desfase (px) que se le permite a la región de entrada mientras camina.
const HOLGURA_RECORTE_PX = 8
const FPS_MAX = 30
// Margen para un segundo clic: colgarlo espera este rato por si era doble.
const ESPERA_CLIC_MS = 300
// Centro del cuerpo dentro del fotograma, en celdas: sobre él se voltea.
const EJE = 36.5
const CELDAS_ALTO_DE_PIE = 21

const RUTA_HOJA = `${GLib.get_user_config_dir()}/ags/modulos/mascotas/assets/lagarto.png`
const DURACIONES: Duraciones = medidas.gestos
const FILAS = Object.keys(medidas.gestos) as Gesto[]

let hoja: Gdk.Texture | null | undefined

/** Una sola textura para todos los monitores, cargada al aparecer por primera
 * vez: con la mascota apagada, que es lo normal, no se toca el disco. */
function obtenerHoja(): Gdk.Texture | null {
  if (hoja !== undefined) return hoja
  try {
    hoja = Gdk.Texture.new_from_filename(RUTA_HOJA)
  } catch (error) {
    hoja = null
    console.error("[mascotas] no se pudo cargar la hoja del lagarto:", error)
  }
  return hoja
}

function clamp(valor: number, minimo: number, maximo: number): number {
  return Math.min(maximo, Math.max(minimo, valor))
}

export default function Lagarto(gdkmonitor: Gdk.Monitor) {
  const { TOP, LEFT, RIGHT } = Astal.WindowAnchor
  const visibilidadBarra = obtenerControlVisibilidadBarra(gdkmonitor)

  // Se activa solo con las CUATRO condiciones a la vez: preferencia encendida,
  // barra visible en esta salida (si la barra está retraída, el lagarto no
  // debe quedar flotando solo en el escritorio), escritorio inactivo y el modo
  // ahorro sin pedir que se retire. El ahorro entra aquí y no en un `visible`
  // aparte porque desmontar es lo único que de verdad ahorra: cada
  // fotograma es un commit de esta capa que Hyprland recompone.
  // Mismo gesto que `spotifyBarSuspended` en `Barra.tsx`.
  const [mostrarPorActividad, setMostrarPorActividad] = createState(false)
  const visible = createComputed(
    [lagartoBarraEnabled, visibilidadBarra.visible, mostrarPorActividad, mascotaSuspended],
    (activado, barraVisible, inactivo, ahorro) => activado && barraVisible && inactivo && !ahorro,
  )

  const lienzo = new LienzoLagarto({ hexpand: true, vexpand: true })
  let reclip: ((inmediato?: boolean) => void) | null = null
  // Geometría cacheada: solo cambia al reconfigurar la pantalla.
  let anchoMonitor = gdkmonitor.get_geometry().width
  let celda = ladoCelda(gdkmonitor.get_scale())
  let anchoCuerpo = CELDAS_CUERPO * celda
  const [altoVentana, setAltoVentana] = createState(Math.ceil(medidas.alto * celda))
  let limiteMin = 0
  let limiteMax = Math.max(0, anchoMonitor - anchoCuerpo)
  const entorno = () => ({ minX: limiteMin, maxX: limiteMax, celda })
  // Espejo simple de `visible`, para no resolver el estado compuesto cada vez.
  let esVisible = false
  let m = estadoInicial(entorno())
  let timerId: number | null = null
  // Pulsación en curso: `null` si no hay, y si ya pasó de clic a arrastre.
  let clicPendienteId: number | null = null
  let ultimoClicUs = 0
  let pulsacion: { x: number, arrastra: boolean } | null = null

  // La barra de esta salida se mide en vez de suponerla: con una altura fija la
  // mascota se metía dentro en cuanto el contenido la hacía crecer.
  let ventanaBarra: Gtk.Window | null = null
  function altoBarra(): number {
    ventanaBarra ??= (app.get_windows() as Astal.Window[])
      .find((w) => w.name === "bar" && w.gdkmonitor === gdkmonitor) ?? null
    return Math.max(ALTO_BARRA_MINIMO, ventanaBarra?.get_height() ?? 0)
  }

  // Margen superior real de la ventana: el borde de la barra salvo
  // mientras está subido a Quick Settings (`subidoAQs`), donde `animarMargen` lo lleva pegado
  // al borde inferior del panel, y de vuelta.
  const [margenSuperior, setMargenSuperior] = createState(ALTO_BARRA_MINIMO)

  // Si la última apertura de Quick Settings lo pilló debajo. Se decide solo al
  // abrirse y se conserva durante el cierre, para bajar a la par del panel.
  let subidoAQs = false

  /** Único punto que decide la franja recorrible. La deduce de los paneles que
   * están abiertos AHORA, no de cuál avisó el último: Quick Settings y el
   * calendario pueden convivir, y recordando solo el último evento cerrar el
   * calendario devolvía al lagarto a la barra con Quick Settings aún abierto
   * (o lo dejaba flotando a su altura después de cerrarse). Subido a Quick
   * Settings solo manda ese panel; en la barra, se suman los límites de ambos lados. */
  function sincronizarFranja() {
    limiteMin = 0
    limiteMax = Math.max(0, anchoMonitor - anchoCuerpo)

    const qsAbierto = quickSettingsVisible.get()
    if (qsAbierto && subidoAQs) {
      const { minX, maxX } = franjaQuickSettings(anchoCuerpo, anchoMonitor)
      limiteMin = minX
      limiteMax = maxX
      m.x = clamp(m.x, minX, maxX)
      return
    }

    if (qsAbierto || notifPanelVisible.get()) {
      const anchoPanel = qsAbierto ? ANCHO_QUICK_SETTINGS : ANCHO_NOTIFICACIONES
      const { empuje, limiteDerecho } = empujeDesdeDerecha(m.x, anchoCuerpo, anchoMonitor, anchoPanel)
      limiteMax = limiteDerecho
      aplicarEmpuje(empuje)
    }
    if (calendarVisible.get()) {
      const { empuje, limiteIzquierdo } = empujeDesdeIzquierda(m.x, anchoMonitor, ANCHO_CALENDARIO)
      limiteMin = limiteIzquierdo
      limiteMax = Math.max(limiteMin, limiteMax)
      aplicarEmpuje(empuje)
    }
  }

  function aplicarEmpuje(empuje: Empuje | null) {
    if (!empuje) return
    m.x = empuje.x
    m.direccion = empuje.direccion
  }

  // Deslizamiento de Quick Settings que se está siguiendo y margen desde el que
  // se empezó a seguir.
  const { movimiento: movimientoQs } = obtenerMovimientoQuickSettings(gdkmonitor)
  let movimiento = movimientoQs.get()
  let margenDesde = ALTO_BARRA_MINIMO
  let tickMargenId: number | null = null

  // Mismo margen que pide QuickSettings.tsx; negativo, cuelga de la zona
  // reservada por la barra en vez de medirse desde el borde de la pantalla.
  // Es un accessor: operar con él sin `.get()` da NaN, y GTK lo toma como 0.
  const margenPanelQs = barTopMargin(37, -1)

  function margenEn(ahoraUs: number) {
    const reposo = altoBarra()
    const margenPanel = margenPanelQs.get()
    const inicioPanel = margenPanel < 0 ? reposo + margenPanel : margenPanel
    return margenConQuickSettings(subidoAQs ? movimiento : null, margenDesde, reposo, inicioPanel, ahoraUs)
  }

  function detenerMargen() {
    if (tickMargenId === null) return
    lienzo.remove_tick_callback(tickMargenId)
    tickMargenId = null
  }

  /** Coloca la ventana donde toca en ese instante y avisa si ya ha llegado. */
  function aplicarMargen(ahoraUs: number): boolean {
    const { margen, terminado } = margenEn(ahoraUs)
    setMargenSuperior(margen)
    return terminado
  }

  /** Sigue a Quick Settings fotograma a fotograma, y solo mientras se desliza.
   * Sin tope de fps a propósito: es un movimiento que provoca el usuario y tiene
   * que ir a la par del panel. Depende de la regla `mascotas-sin-anim` de
   * hypr/gigishell/reglas.lua: sin ella Hyprland anima además cada cambio de
   * margen (~380 ms) y el lagarto va a remolque. */
  function animarMargen() {
    if (!esVisible) return
    if (aplicarMargen(GLib.get_monotonic_time())) { detenerMargen(); return }
    if (tickMargenId !== null) return
    tickMargenId = lienzo.add_tick_callback((_widget, reloj) => {
      if (!aplicarMargen(reloj.get_frame_time())) return true
      tickMargenId = null
      return false
    })
  }

  // Posición y postura con las que se calculó la región de entrada vigente.
  let xRecortada = Number.NaN
  let colgadoRecortado = false

  function pintar() {
    const textura = esVisible ? obtenerHoja() : null
    if (!textura) return
    lienzo.dibujo = {
      hoja: textura,
      ancho: medidas.ancho,
      alto: medidas.alto,
      fila: FILAS.indexOf(m.gesto),
      columna: m.fotograma,
      celda,
      centroX: m.x + anchoCuerpo / 2,
      eje: EJE,
      direccion: m.direccion,
    }
    lienzo.queue_draw()

    // Rehacer la región mide, habla con el compositor y pide otro frame: andando
    // se le permite un desfase, que se salda al pararse (cuando lo van a pulsar).
    // Durante el arrastre la región es la franja entera y no hay nada que seguir.
    if (pulsacion?.arrastra) return
    const colgado = estaColgado(m.gesto)
    const desvio = Math.abs(m.x - xRecortada)
    if (colgado === colgadoRecortado && (seDesplaza(m.gesto) ? desvio < HOLGURA_RECORTE_PX : desvio === 0)) return
    recortar()
  }

  function recortar() {
    xRecortada = m.x
    colgadoRecortado = estaColgado(m.gesto)
    reclip?.()
  }

  function detenerTimer() {
    if (timerId === null) return
    GLib.source_remove(timerId)
    timerId = null
  }

  /** Un temporizador por fotograma, con lo que dura ese fotograma. */
  function programar(ms: number) {
    detenerTimer()
    if (!esVisible) return
    timerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.max(ms, Math.ceil(1000 / topeFps(FPS_MAX))), () => {
      timerId = null
      // Si el aviso de soltar no llegara, se quedaría sujeto para siempre.
      if (pulsacion && !gesto.is_active()) terminarPulsacion(true)
      const duracion = avanzar(m, DURACIONES, entorno())
      pintar()
      // La barra puede cambiar de alto con la mascota ya fuera (al arrancar aún
      // no está medida); si no ha cambiado, esto no toca la ventana.
      if (tickMargenId === null) aplicarMargen(GLib.get_monotonic_time())
      programar(duracion)
      return GLib.SOURCE_REMOVE
    })
  }

  function mostrarGesto() {
    pintar()
    programar(DURACIONES[m.gesto][m.fotograma])
  }

  function aparecer() {
    // Punto de partida nuevo en cada aparición. Si ya hay un panel abierto,
    // respeta su franja desde el primer fotograma.
    m = estadoInicial(entorno())
    pulsacion = null
    xRecortada = Number.NaN
    // Subido a Quick Settings ya abierto sale directamente en su borde; si el panel
    // aún se está deslizando, se une a mitad de recorrido.
    animarMargen()
    mostrarGesto()
  }

  // El temporizador solo corre mientras la ventana está visible: oculto no
  // cuesta ni un timeout, mismo principio que la onda de Spotify.
  const bajaVisibilidad = visible.subscribe(() => {
    esVisible = visible.get()
    if (esVisible) aparecer()
    else {
      detenerTimer()
      detenerMargen()
      cancelarClicPendiente()
    }
  })

  // La escucha del escritorio solo se mantiene mientras la mascota pueda
  // llegar a salir. Con la preferencia apagada -el caso por defecto- o en modo
  // ahorro, esto no cuesta ni una consulta a Hyprland: `suscribirActividadMascota`
  // se ejecuta ante CUALQUIER evento de ventana (abrir, cerrar, mover, cambiar
  // el foco, que con `follow_mouse` salta al cruzar el puntero de una ventana a
  // otra), y hacerlo para alimentar un widget que nadie va a ver es trabajo
  // puro por monitor. Al volver a suscribirse el valor llega de nuevo en el
  // acto, así que no hace falta sembrar nada a mano.
  let bajaActividad: (() => void) | null = null
  function sincronizarEscuchaActividad() {
    const debeEscuchar = lagartoBarraEnabled.get() && !mascotaSuspended.get()
    if (debeEscuchar === (bajaActividad !== null)) return
    if (debeEscuchar) {
      bajaActividad = suscribirActividadMascota(gdkmonitor, setMostrarPorActividad)
      return
    }
    const baja = bajaActividad
    bajaActividad = null
    baja?.()
  }
  const bajaPreferencia = lagartoBarraEnabled.subscribe(sincronizarEscuchaActividad)
  const bajaAhorro = mascotaSuspended.subscribe(sincronizarEscuchaActividad)
  sincronizarEscuchaActividad()

  function alCambiarPantalla() {
    anchoMonitor = gdkmonitor.get_geometry().width
    celda = ladoCelda(gdkmonitor.get_scale())
    anchoCuerpo = CELDAS_CUERPO * celda
    setAltoVentana(Math.ceil(medidas.alto * celda))
    sincronizarFranja()
    m.x = clamp(m.x, limiteMin, limiteMax)
    pintar()
  }
  const idsPantalla = ["notify::geometry", "notify::scale"]
    .map((senal) => gdkmonitor.connect(senal, alCambiarPantalla))

  // Notificaciones y Calendario empujan al lagarto fuera de su hueco y no lo
  // dejan volver mientras sigan abiertos; a Quick Settings se sube si lo
  // pilla debajo, y pasea por su borde inferior hasta que se cierra. Cualquier cambio en uno reevalúa los
  // tres (ver `sincronizarFranja`).
  function alCambiarPaneles() {
    sincronizarFranja()
    pintar()
  }
  const bajaNotif = notifPanelVisible.subscribe(alCambiarPaneles)
  const bajaCalendario = calendarVisible.subscribe(alCambiarPaneles)
  const bajaQuickSettings = quickSettingsVisible.subscribe(() => {
    if (quickSettingsVisible.get()) subidoAQs = seSubeAQuickSettings(m.x, anchoCuerpo, anchoMonitor)
    alCambiarPaneles()
  })

  const bajaMovimientoQs = movimientoQs.subscribe(() => {
    const nuevo = movimientoQs.get()
    // Un cambio de alto conserva `inicioUs`: es el mismo deslizamiento, no otro.
    if (nuevo?.inicioUs !== movimiento?.inicioUs) {
      margenDesde = margenEn(GLib.get_monotonic_time()).margen
    }
    movimiento = nuevo
    animarMargen()
  })

  onCleanup(() => {
    detenerTimer()
    detenerMargen()
    cancelarClicPendiente()
    for (const id of idsPantalla) gdkmonitor.disconnect(id)
    bajaVisibilidad()
    bajaPreferencia()
    bajaAhorro()
    bajaActividad?.()
    bajaNotif()
    bajaCalendario()
    bajaQuickSettings()
    bajaMovimientoQs()
  })

  function cancelarClicPendiente() {
    if (clicPendienteId === null) return
    GLib.source_remove(clicPendienteId)
    clicPendienteId = null
  }

  function alPulsar() {
    const ahora = GLib.get_monotonic_time()
    const doble = ahora - ultimoClicUs < ESPERA_CLIC_MS * 1000
    cancelarClicPendiente()
    // Tras un doble, el siguiente clic empieza de cero.
    ultimoClicUs = doble ? 0 : ahora
    if (doble) pulsarDoble(m)
    else if (estaColgado(m.gesto)) pulsar(m, entorno())
    else {
      clicPendienteId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ESPERA_CLIC_MS, () => {
        clicPendienteId = null
        pulsar(m, entorno())
        mostrarGesto()
        return GLib.SOURCE_REMOVE
      })
      return
    }
    mostrarGesto()
  }

  function terminarPulsacion(cancelada: boolean) {
    if (!pulsacion) return
    const arrastraba = pulsacion.arrastra
    pulsacion = null
    if (arrastraba) {
      soltar(m)
      mostrarGesto()
      recortar()
    } else if (!cancelada) alPulsar()
  }

  // Un solo gesto decide clic o arrastre al soltar. Mide sobre el lienzo, que no
  // se mueve, así que el desplazamiento es siempre el del puntero.
  const gesto = new Gtk.GestureDrag({ button: Gdk.BUTTON_PRIMARY })
  gesto.connect("drag-begin", () => { pulsacion = { x: m.x, arrastra: false } })
  gesto.connect("drag-update", (_gesto: Gtk.GestureDrag, dx: number, dy: number) => {
    if (!pulsacion) return
    if (!pulsacion.arrastra) {
      if (Math.abs(dx) < UMBRAL_ARRASTRE_PX && Math.abs(dy) < UMBRAL_ARRASTRE_PX) return
      pulsacion.arrastra = true
      cancelarClicPendiente()
      // La franja entera recibe entrada mientras dure: recortada al cuerpo, el
      // puntero se salía de la región al adelantarse y el arrastre se cortaba.
      reclip?.(true)
      agarrar(m)
      programar(DURACIONES[m.gesto][m.fotograma])
    }
    m.x = clamp(pulsacion.x + dx, limiteMin, limiteMax)
    pintar()
  })
  gesto.connect("cancel", () => terminarPulsacion(true))
  gesto.connect("drag-end", () => terminarPulsacion(false))
  lienzo.add_controller(gesto)

  const win = (
    <window
      name="lagarto-mascota"
      namespace="gigishell-mascotas"
      visible={visible}
      gdkmonitor={gdkmonitor}
      layer={Astal.Layer.TOP}
      exclusivity={Astal.Exclusivity.IGNORE}
      focusable={false}
      anchor={TOP | LEFT | RIGHT}
      application={app}
      marginTop={margenSuperior}
      heightRequest={altoVentana}
      cssClasses={["lagarto-window"]}
    >
      {lienzo}
    </window>
  ) as Gtk.Window

  // El cuerpo no es un widget, así que se le da al recorte su rectángulo.
  const cuerpo = {
    compute_bounds: () => [true, {
      origin: { x: m.x, y: 0 },
      size: { width: anchoCuerpo, height: (estaColgado(m.gesto) ? medidas.alto : CELDAS_ALTO_DE_PIE) * celda },
    }],
  }
  reclip = clipWindowInputToContent(win, [cuerpo], {
    vaciarAlMapear: true,
    superficieCompletaMientras: () => pulsacion?.arrastra ?? false,
  })

  // `subscribe` no emite al suscribirse: si al construir la ventana ya se dan
  // las condiciones, nadie llamaría a `aparecer()`.
  if (visible.get()) {
    esVisible = true
    aparecer()
  }

  return win
}
