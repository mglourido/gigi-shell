import { Gtk } from "ags/gtk4"
import { onCleanup } from "ags"
import GLib from "gi://GLib"
import TextoCentradoPorTinta from "../../../../../componentes/TextoCentradoPorTinta"
import { orionVisible, activeSection } from "../../../state"
import { clientesJuego } from "../../../../../servicios/juegos/registro"
import {
  reproductoresMultimedia, revisionMultimedia, obtenerEstadoReproductor, type EstadoReproductor,
} from "../../../../../servicios/multimedia/mpris"
import { alternarReproduccion } from "../../../../../servicios/multimedia/controlReproductor"
import { findMediaClient } from "../../../../../servicios/multimedia/mediaClient"
import { resolveMediaLengthSeconds, safeMediaPosition, formatMediaTime } from "../../../../../servicios/multimedia/mediaProgress"
import { ACENTO_MEDIA_PREDETERMINADO, semillaDeCaratula, tonosDeAcento } from "../../../../../servicios/multimedia/colorCaratula"
import { cambiosDispositivo, describirDispositivo, pedirDispositivo } from "../../../../../servicios/multimedia/dispositivoActual"
import { enfocarVentana } from "../../../../../servicios/ventanas/acciones"
import { obtenerHyprland } from "../../../../../servicios/escritorios/controlador"
import { streamEsDeReproductor } from "../../../../../servicios/multimedia/streamDeReproductor"
import { propsDeStream } from "../../../../../servicios/multimedia/presetsApps"
import { crearVolumenApp } from "./volumenApp"
import { vaciarCaja } from "../../shared/gtkUtils"
import { vaciarArbol } from "../../../../../utilidades/vaciarWidget"
import { escalaDeWidget, hzDeWidget, intervaloPorPixel } from "../../../../../utilidades/fpsRecorrido"
import { ticInicio } from "../../../data/ticInicio"
import { cajaFija, etiqueta, SIN_RECORTE, conReconstruccionPerezosa } from "./utilidadesFranja"

const hypr = obtenerHyprland()

// ── Tarjeta: Sonando ──────────────────────────────────────────────────────────
// Del servicio MPRIS compartido (el mismo de Quick Settings y la barra): cero
// sondeo propio y un solo registro de señales para todo el shell.
//
// Con varios reproductores es un CARRUSEL como el de Quick Settings: ‹ 1/N › en
// la cabecera, rueda del ratón encima de la tarjeta y el mismo deslizamiento de
// salida/entrada. Al abrir Orion se entra por el que está SONANDO; si ninguno
// suena, por el primero con pista (en pausa). La selección se guarda por
// `bus_name`, no por índice: si un reproductor aparece o se va mientras miras
// otro, sigues viendo el mismo.

export type FiltroSonando = "todos" | "spotify" | "otros"
export type LadoSonando = "izq" | "der"

export const hayJuegos = () => clientesJuego.get().length > 0
export const hayReproductor = () => reproductoresMultimedia.get().length > 0
export const hayPisoAhora = () => hayJuegos() || hayReproductor()

/** Los reproductores con pista que entran en un filtro. «todos» lleva Spotify delante: es el que
 *  da nombre a la tarjeta cuando los demás se meten en su paginador. */
function reproductoresConPista(filtro: FiltroSonando = "todos"): { r: any; e: EstadoReproductor }[] {
  const con = reproductoresMultimedia.get()
    .map(r => ({ r, e: obtenerEstadoReproductor(r) }))
    .filter((x): x is { r: any; e: EstadoReproductor } => !!x.e)
  if (filtro === "spotify") return con.filter(x => x.e.esSpotify)
  if (filtro === "otros") return con.filter(x => !x.e.esSpotify)
  return [...con.filter(x => x.e.esSpotify), ...con.filter(x => !x.e.esSpotify)]
}

/**
 * Qué enseña cada mitad de «Sonando». Se calcula al momento a partir de los reproductores y
 * de si hay un juego, sin estado guardado: así ninguna tarjeta se reconstruye con un reparto
 * viejo.
 *  - Spotify y otros, sin juego: Spotify a la izquierda (en exclusiva) y el resto a la derecha.
 *  - Con un juego: «Jugando ahora» se queda la derecha y los demás pasan al paginador de la
 *    tarjeta de la izquierda, tras Spotify.
 *  - Solo uno de los dos grupos: una tarjeta a la izquierda (la mitad derecha queda libre).
 */
export function repartoSonando(): { izq: FiltroSonando | null; der: FiltroSonando | null } {
  const con = reproductoresConPista()
  if (con.length === 0) return { izq: null, der: null }
  const hayOtros = con.some(x => !x.e.esSpotify)
  if (hayJuegos() || !hayOtros || !con.some(x => x.e.esSpotify)) return { izq: "todos", der: null }
  return { izq: "spotify", der: "otros" }
}

// Lado de la carátula: el alto de la columna de al lado, menos un respiro.
const TAM_PORTADA = 72

function botonControl(icono: string, activo: boolean, alPulsar: () => void, clases: string[] = []): Gtk.Button {
  const b = new Gtk.Button({ cssClasses: ["fs-control", ...clases], valign: Gtk.Align.CENTER })
  b.set_child(new Gtk.Image({ iconName: icono, pixelSize: clases.includes("principal") ? 13 : 11 }))
  b.set_sensitive(activo)
  b.connect("clicked", alPulsar)
  return b
}

export function TarjetaSonando(lado: LadoSonando): Gtk.Widget {
  const delLado = () => reproductoresConPista(repartoSonando()[lado] ?? "todos")
  const tarjeta = new Gtk.Box({ cssClasses: ["fx-tarjeta", "fs-tarjeta"], hexpand: true })
  tarjeta.set_overflow(Gtk.Overflow.HIDDEN)
  // Lo que se desliza al cambiar de reproductor; el marco de la tarjeta se queda.
  const caja = new Gtk.Box({ cssClasses: ["fs-contenido"], spacing: 10, hexpand: true })
  tarjeta.append(caja)

  // UN acento para toda la tarjeta: el de la carátula (`tonosDeAcento(...).acentoLegible`,
  // la misma regla que el seekbar de Quick Settings). Antes la barra de progreso lo
  // llevaba y el play y el volumen iban con el acento del tema, y no casaban. Se
  // publica como la variable CSS `--fs-acento` en un proveedor de ESTA tarjeta (los
  // hijos la heredan) y `orion.scss` la usa en el play, el volumen y el glifo sin
  // carátula; la barra la pinta el código con el mismo color. El proveedor solo se
  // recarga si el color cambia: no en cada reconstrucción.
  const proveedorAcento = new Gtk.CssProvider()
  tarjeta.get_style_context().add_provider(proveedorAcento, Gtk.STYLE_PROVIDER_PRIORITY_USER)
  let acentoCss = ""
  function pintarAcento() {
    const [r, g, b] = tonosDeAcento(prSemilla).acentoLegible
    const css = `* { --fs-acento: rgb(${r}, ${g}, ${b}); }`
    if (css === acentoCss) return
    acentoCss = css
    proveedorAcento.load_from_string(css)
  }

  // Dónde suena: se pide a `dispositivoActual.ts` solo con Inicio a la vista (sin
  // sondeo; con Spotify, una consulta a la Web API al abrir y en cada cambio de pista).
  let soltarDispositivo: (() => void) | null = null
  const sincronizarDispositivo = () => {
    if (orionVisible.get() && activeSection.get() === "inicio") soltarDispositivo ??= pedirDispositivo()
    else { soltarDispositivo?.(); soltarDispositivo = null }
  }
  onCleanup(orionVisible.subscribe(sincronizarDispositivo))
  onCleanup(activeSection.subscribe(sincronizarDispositivo))
  onCleanup(() => soltarDispositivo?.())

  let seleccion: string | null = null
  let cambiando = false

  /** El reproductor elegido, o el principal si el elegido ya no está. */
  function actual() {
    const con = delLado()
    const i = seleccion ? con.findIndex(x => x.r.bus_name === seleccion) : -1
    if (i >= 0) return { ...con[i], indice: i, total: con.length }
    const p = con.find(x => x.e.reproduciendo) ?? con[0]
    if (!p) return null
    seleccion = p.r.bus_name
    return { ...p, indice: con.indexOf(p), total: con.length }
  }

  function paso(delta: 1 | -1) {
    const con = delLado()
    if (con.length < 2 || cambiando) return
    const destino = () => {
      const lista = delLado()
      if (lista.length < 2) return
      const i = Math.max(0, lista.findIndex(x => x.r.bus_name === seleccion))
      seleccion = lista[(i + delta + lista.length) % lista.length].r.bus_name
      reconstruir()
    }
    // Mismo deslizamiento que Quick Settings: sale hacia un lado, el nuevo entra
    // desde el opuesto (colocado sin transición y soltado un frame después).
    cambiando = true
    const dir = delta > 0 ? "next" : "prev"
    caja.add_css_class(`switch-out-${dir}`)
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 110, () => {
      destino()
      caja.remove_css_class(`switch-out-${dir}`)
      caja.add_css_class(`switch-enter-${dir}`)
      GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
        caja.remove_css_class(`switch-enter-${dir}`)
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 130, () => { cambiando = false; return GLib.SOURCE_REMOVE })
        return GLib.SOURCE_REMOVE
      })
      return GLib.SOURCE_REMOVE
    })
  }

  const rueda = new Gtk.EventControllerScroll({
    flags: Gtk.EventControllerScrollFlags.BOTH_AXES | Gtk.EventControllerScrollFlags.DISCRETE,
  })
  rueda.connect("scroll", (_c, dx, dy) => {
    const d = Math.abs(dx) > Math.abs(dy) ? dx : dy
    if (d === 0 || delLado().length < 2) return false
    paso(d > 0 ? 1 : -1)
    return true
  })
  tarjeta.add_controller(rueda)

  // Cada apertura de Orion vuelve a entrar por el que suena (se registra antes
  // que la reconstrucción perezosa, así esta ya ve la selección limpia).
  onCleanup(orionVisible.subscribe(() => { if (orionVisible.get()) seleccion = null }))

  // ── Barra de progreso ──
  // DOBLE barra, partida en la posición por un hueco: la izquierda (lo que ya ha
  // sonado) lleva el acento de la tarjeta (`--fs-acento`, ver `pintarAcento`), y
  // la derecha (lo que queda) un
  // color fijo sacado del CSS (`.fs-progreso { color }`), que va con el fondo de
  // Orion y no cambia con la pista. Es un único DrawingArea que sobrevive a las
  // reconstrucciones: el sondeo de 1 s solo lo repinta, no rehace la tarjeta.
  const ALTO_BARRA = 3
  const HUECO = 3
  const progreso = new Gtk.DrawingArea({ cssClasses: ["fs-progreso"], hexpand: true, canTarget: false })
  progreso.set_content_height(ALTO_BARRA)
  // Tiempos a los lados: lo que lleva y lo que QUEDA (con signo menos, como en un
  // reproductor). Ancho fijo en
  // caracteres para que la barra no baile al pasar de 9:59 a 10:00.
  const lblLleva = new Gtk.Label({ cssClasses: ["fs-tiempo"], xalign: 0, widthChars: 5 })
  const lblQueda = new Gtk.Label({ cssClasses: ["fs-tiempo"], xalign: 1, widthChars: 6 })
  const filaProgreso = new Gtk.Box({ cssClasses: ["fs-fila-progreso"], spacing: 5 })
  filaProgreso.append(lblLleva)
  filaProgreso.append(progreso)
  filaProgreso.append(lblQueda)
  let prJugador: any = null
  let prDuracion: number | null = null
  let prSemilla = ACENTO_MEDIA_PREDETERMINADO

  function duracionDe(r: any): number | null {
    let cruda: unknown = null
    try { cruda = r.get_meta?.("mpris:length")?.deep_unpack?.() } catch (_) {}
    return resolveMediaLengthSeconds(r.length, cruda)
  }

  progreso.set_draw_func((_a, cr, ancho, alto) => {
    if (!prJugador || !prDuracion || mostrada === null) return
    const fraccion = mostrada
    const y = (alto - ALTO_BARRA) / 2
    const radio = ALTO_BARRA / 2
    const tramo = (x: number, w: number) => {
      if (w <= 0) return
      const rr = Math.min(radio, w / 2)
      cr.newPath()
      cr.arc(x + w - rr, y + rr, rr, -Math.PI / 2, 0)
      cr.arc(x + w - rr, y + ALTO_BARRA - rr, rr, 0, Math.PI / 2)
      cr.arc(x + rr, y + ALTO_BARRA - rr, rr, Math.PI / 2, Math.PI)
      cr.arc(x + rr, y + rr, rr, Math.PI, 1.5 * Math.PI)
      cr.closePath()
      cr.fill()
    }
    // El hueco solo existe entre dos tramos: en 0 % y en 100 % la barra es entera.
    const corte = ancho * fraccion
    const finIzq = fraccion >= 1 ? ancho : Math.max(0, corte - HUECO / 2)
    const iniDer = fraccion <= 0 ? 0 : Math.min(ancho, corte + HUECO / 2)

    const [r, g, b] = tonosDeAcento(prSemilla).acentoLegible
    cr.setSourceRGBA(r / 255, g / 255, b / 255, 1)
    tramo(0, finIzq)

    const c = progreso.get_color()
    cr.setSourceRGBA(c.red, c.green, c.blue, c.alpha)
    tramo(iniDer, ancho - iniDer)
  })

  // El corte entre los dos tramos no salta: se DESLIZA hasta la posición nueva
  // (ease-out). Cubre una búsqueda, el cambio de pista (vuelve hacia el
  // principio) y el de reproductor.
  //
  // **Va con un temporizador propio, NO con el reloj de frames, y a la cadencia que
  // pide el salto.** Un tick callback corre a la frecuencia del monitor: a 240 Hz,
  // animar 450 ms en cada segundo de reproducción eran ~108 redibujados por segundo
  // mientras sonaba algo. El intervalo sale de `intervaloPorPixel`: una actualización
  // por píxel físico en el tramo más rápido del ease-out (3× la velocidad media),
  // sin pasar de los Hz del monitor. Un salto de 3 px se anima a ~20 fps; uno que
  // cruza la barra, a la frecuencia de la pantalla. No pasa por `topeFps()`: es un
  // movimiento que sigue la vista, no una animación de fondo.
  //
  // Y el avance normal de cada segundo NO se anima: en una pista de 3 min la
  // barra avanza menos de un píxel por segundo, así que animarlo sería gastar
  // redibujados en algo invisible. Solo se anima un salto de más de ~2 px.
  const DURACION_ANIM_US = 450_000
  const SALTO_MIN_PX = 2
  let mostrada: number | null = null
  let animDesde = 0
  let animHasta = 0
  let animInicioUs = 0
  let tickAnim: number | null = null

  function pararAnimacion() {
    if (tickAnim !== null) { GLib.source_remove(tickAnim); tickAnim = null }
  }

  function irA(fraccion: number) {
    const ancho = progreso.get_width()
    const salto = mostrada === null ? Infinity : Math.abs(fraccion - mostrada) * ancho
    if (mostrada === null || !progreso.get_mapped() || salto < SALTO_MIN_PX) {
      // Primera vez, sin pintar, o un avance que no llega a verse animado.
      pararAnimacion()
      mostrada = fraccion
      progreso.queue_draw()
      return
    }
    animDesde = mostrada
    animHasta = fraccion
    animInicioUs = GLib.get_monotonic_time()
    // Un salto nuevo a media animación reprograma: su recorrido puede pedir otra cadencia.
    pararAnimacion()
    const pxPorSegundo = 3 * salto * escalaDeWidget(progreso) / (DURACION_ANIM_US / 1e6)
    tickAnim = GLib.timeout_add(GLib.PRIORITY_DEFAULT, intervaloPorPixel(pxPorSegundo, hzDeWidget(progreso)), () => {
      const t = Math.min(1, (GLib.get_monotonic_time() - animInicioUs) / DURACION_ANIM_US)
      const suave = 1 - Math.pow(1 - t, 3)
      mostrada = animDesde + (animHasta - animDesde) * suave
      progreso.queue_draw()
      if (t < 1) return GLib.SOURCE_CONTINUE
      tickAnim = null
      return GLib.SOURCE_REMOVE
    })
  }

  function actualizarTiempo() {
    if (!prJugador || !prDuracion) return
    const pos = safeMediaPosition(prJugador.position, prDuracion)
    lblLleva.label = formatMediaTime(pos)
    lblQueda.label = `-${formatMediaTime(prDuracion - pos)}`
    irA(pos / prDuracion)
  }

  // Posición (MPRIS no notifica el avance): con el tic COMPARTIDO de Inicio
  // (`data/ticInicio.ts`), el mismo de las métricas. Solo late con Orion abierto
  // y en Inicio, así que cerrado no hay nada que quitar aquí.
  onCleanup(ticInicio.subscribe(actualizarTiempo))
  onCleanup(pararAnimacion)
  // Al reabrir Orion la barra aparece ya en su sitio: animar desde donde se quedó
  // al cerrar (quizá minutos atrás) sería un barrido sin significado.
  onCleanup(orionVisible.subscribe(() => { if (!orionVisible.get()) { pararAnimacion(); mostrada = null } }))

  // ── Volumen de la app ── (`volumenApp.ts`, compartido con «Jugando ahora»)
  // Solo el de ESTE reproductor, a la derecha de sus controles.
  const volumenApp = crearVolumenApp((streams) => {
    const r = prJugador
    return r ? streams.filter((s: any) => streamEsDeReproductor(propsDeStream(s), {
      entry: r.entry, busName: r.bus_name, identity: r.identity,
    })) : []
  })
  const filaVolumen = volumenApp.fila
  const enlazarVolumen = volumenApp.enlazar

  function reconstruir() {
    // Rehacer la tarjeta saca el deslizador de su padre: a mitad de arrastre GTK cancela el gesto
    // y el volumen se «suelta». Se espera a que el usuario lo suelte.
    if (volumenApp.arrastrando()) { volumenApp.alSoltar(reconstruir); return }
    // Antes de vaciar la caja, que vacía también lo que lleva dentro: estas dos se reutilizan.
    ;(filaProgreso.get_parent() as Gtk.Box | null)?.remove(filaProgreso)
    ;(filaVolumen.get_parent() as Gtk.Box | null)?.remove(filaVolumen)
    vaciarCaja(caja)
    const sel = actual()
    prJugador = sel?.r ?? null
    prDuracion = sel ? duracionDe(sel.r) : null
    enlazarVolumen()
    if (!sel) return
    const { r, e, indice, total } = sel
    const rutaCaratula = e.caratula ? e.caratula.replace(/^file:\/\//, "") : ""
    prSemilla = rutaCaratula && !rutaCaratula.startsWith("http") && GLib.file_test(rutaCaratula, GLib.FileTest.EXISTS)
      ? semillaDeCaratula(rutaCaratula)
      : ACENTO_MEDIA_PREDETERMINADO

    pintarAcento()

    // Disposición (issue #330): carátula a la izquierda y, a su lado, UNA columna:
    // cabecera (estado · app · dispositivo, y ‹1/N› a la derecha), título, artista,
    // progreso con tiempos y, debajo, los controles con el volumen en la misma fila.
    // La columna se estira y la barra de progreso con ella: con la tarjeta a todo
    // el ancho ya no queda texto a un lado, controles al otro y un hueco en medio.
    //
    // Carátula y textos llevan a la app, pero son DOS botones: entre ellos va la
    // cabecera con las flechas del paginador, y un botón dentro de otro activaría
    // los dos (pulsar una flecha llevaba a la app).
    const cliente = () => findMediaClient(r, hypr.get_clients?.() ?? [])
    const origen = String(r.identity || "")
    // Como el clic derecho del reproductor de Quick Settings: lleva a la VENTANA
    // que reproduce (escritorio incluido). `raise()` de MPRIS queda de reserva
    // para un reproductor sin ventana localizable. Orion NO se oculta: se va a
    // la app sin perder el lanzador (a diferencia de "Jugando ahora").
    const irALaApp = () => {
      const c = cliente()
      if (c?.address) { enfocarVentana(String(c.address)); return }
      if (!r.can_raise) return
      try { r.raise() } catch (_) {}
    }
    const botonAbrir = (hijo: Gtk.Widget, clases: string[]) => {
      const b = new Gtk.Button({ cssClasses: ["fs-abrir", ...clases] })
      b.set_child(hijo)
      b.connect("clicked", irALaApp)
      return b
    }

    const portada = new Gtk.Box({ cssClasses: ["fs-portada"] })
    portada.set_overflow(Gtk.Overflow.HIDDEN)
    if (rutaCaratula && !rutaCaratula.startsWith("http") && GLib.file_test(rutaCaratula, GLib.FileTest.EXISTS)) {
      const pic = Gtk.Picture.new_for_filename(rutaCaratula)
      pic.content_fit = Gtk.ContentFit.COVER
      portada.append(cajaFija(pic, TAM_PORTADA, TAM_PORTADA))
    } else {
      // Un glifo de Nerd Font desborda su avance: un label lo dejaba descentrado en la portada.
      // La caja corta con `hexpand`/`vexpand` en `false` la expansión del área de dibujo.
      const glifo = cajaFija(TextoCentradoPorTinta({ texto: "󰎆", cssClasses: ["fs-portada-glifo"] }), TAM_PORTADA, TAM_PORTADA)
      glifo.hexpand = false
      glifo.vexpand = false
      portada.append(glifo)
    }
    const abrirPortada = botonAbrir(portada, ["fs-abrir-portada"])
    // Sin esto el botón se estira al alto de la columna y el fondo asoma bajo la imagen.
    abrirPortada.valign = Gtk.Align.CENTER
    caja.append(abrirPortada)

    const columna = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL, cssClasses: ["fs-columna"], valign: Gtk.Align.CENTER, hexpand: true,
    })

    const cabecera = new Gtk.Box({ cssClasses: ["fs-cabecera"], spacing: 6 })
    cabecera.append(etiqueta(e.reproduciendo ? "SONANDO" : "EN PAUSA", ["fi-eyebrow", ...(e.reproduciendo ? ["sonando"] : [])], SIN_RECORTE))
    if (origen) cabecera.append(etiqueta(origen, ["fs-origen"], { maxWidthChars: 14 }))
    cabecera.append(new Gtk.Box({ hexpand: true }))
    // Dónde suena, a la derecha pero a la izquierda del paginador ‹1/N›.
    const disp = describirDispositivo(e)
    if (disp) {
      const chip = new Gtk.Box({ cssClasses: ["fs-dispositivo", ...(disp.local ? [] : ["externo"])], spacing: 5 })
      chip.append(new Gtk.Label({ label: disp.glifo, cssClasses: ["fs-dispositivo-glifo"] }))
      chip.append(etiqueta(disp.nombre, ["fs-dispositivo-nombre"], { maxWidthChars: 16 }))
      cabecera.append(chip)
    }
    if (total > 1) {
      const nav = new Gtk.Box({ cssClasses: ["fs-nav"], valign: Gtk.Align.CENTER })
      const flecha = (glifo: string, delta: 1 | -1) => {
        const b = new Gtk.Button({ cssClasses: ["fs-cambiar"] })
        b.set_child(new Gtk.Label({ label: glifo }))
        b.connect("clicked", () => paso(delta))
        return b
      }
      nav.append(flecha("󰅁", -1))
      nav.append(etiqueta(`${indice + 1}/${total}`, ["fs-cuenta"], SIN_RECORTE))
      nav.append(flecha("󰅂", 1))
      cabecera.append(nav)
    }
    columna.append(cabecera)

    const textos = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL })
    textos.append(etiqueta(e.titulo, ["fs-titulo"]))
    // Siempre hay línea de artista (vacía si no lo hay): quitarla encogería la tarjeta.
    textos.append(etiqueta(e.artista || "\u00a0", ["fs-artista"]))
    columna.append(botonAbrir(textos, ["fs-abrir-texto"]))

    // Un directo (o un reproductor sin duración) no tiene progreso que enseñar, pero la fila
    // se queda reservada e invisible: con ella la tarjeta mide siempre lo mismo.
    columna.append(filaProgreso)
    filaProgreso.set_opacity(prDuracion ? 1 : 0)
    filaProgreso.can_target = !!prDuracion
    if (prDuracion) actualizarTiempo()

    const filaControles = new Gtk.Box({ cssClasses: ["fs-fila-controles"], spacing: 14 })
    const controles = new Gtk.Box({ spacing: 4, valign: Gtk.Align.CENTER })
    controles.append(botonControl("media-skip-backward-symbolic", !!r.can_go_previous, () => { try { r.previous() } catch (_) {} }))
    controles.append(botonControl(
      e.reproduciendo ? "media-playback-pause-symbolic" : "media-playback-start-symbolic",
      !!r.can_control,
      () => alternarReproduccion(r), ["principal"],
    ))
    controles.append(botonControl("media-skip-forward-symbolic", !!r.can_go_next, () => { try { r.next() } catch (_) {} }))
    filaControles.append(controles)
    filaControles.append(filaVolumen)
    columna.append(filaControles)
    caja.append(columna)
  }

  // `revisionMultimedia` sube en cada cambio de un reproductor (pista, estado,
  // carátula resuelta) salvo la posición, que es lo único que cambia por segundo.
  // `cambiosDispositivo`: llega la respuesta de la Web API con el dispositivo.
  // Sin reproductor está descolgada y el vaciado de la ventana no la ve; su dibujo retenía la tarjeta
  // entera, deslizador incluido, cada vez que se iba un monitor.
  onCleanup(() => vaciarArbol(filaProgreso))
  return conReconstruccionPerezosa(tarjeta, reconstruir, [reproductoresMultimedia, revisionMultimedia, cambiosDispositivo, clientesJuego])
}
