import { Gtk, Gdk } from "ags/gtk4"
import { createState, createComputed, onCleanup } from "ags"
import GLib from "gi://GLib"
import AstalHyprland from "gi://AstalHyprland"
import type Gio from "gi://Gio"
import GdkPixbuf from "gi://GdkPixbuf"
import { ACENTO_MEDIA_PREDETERMINADO, tonosDeAcento, semillaDeCaratula } from "../../servicios/multimedia/colorCaratula"
import cairo from "gi://cairo"
import { quickSettingsVisible, closeAllPanels } from "../../estado/shell"
import { powerSaveActive } from "../../servicios/energia/powerState"
import { topeFps } from "../../servicios/pantalla/fps"
import * as Spotify from "../../servicios/spotify/SpotifyService"
import { spotifyVinculado } from "../../servicios/spotify/vinculacion"
import { connectSpotify, describirDispositivo, pedirDispositivo } from "../../servicios/multimedia/dispositivoActual"
import type { DispositivoReproduccion } from "../../servicios/multimedia/dispositivoReproduccion"
import { obtenerGlifoAplicacion as getIcon } from "../../servicios/aplicaciones/glifos"
import { obtenerEntradaEscritorio } from "../../servicios/aplicaciones/entradasEscritorio"
import {
  isLiveStreamLength,
  resolveMediaLengthSeconds,
  safeMediaPosition,
  formatMediaTime,
} from "../../servicios/multimedia/mediaProgress"
import { findMediaClient } from "../../servicios/multimedia/mediaClient"
import { obtenerEstadoReproductor, reproductoresMultimedia, revisionMultimedia } from "../../servicios/multimedia/mpris"
import { pintarOndasProgreso } from "./componentes/ondasProgreso"
import { cambiarPista, leerDuracionPublicada, prepararDuracionFirefox } from "../../servicios/multimedia/controlReproductor"
import { enfocarVentana } from "../../servicios/ventanas/acciones"

export default function QsMedia() {
  const hypr = AstalHyprland.get_default()

  const [title, setTitle] = createState("Sin reproducción")
  const [artist, setArtist] = createState("")
  const [isPlaying, setIsPlaying] = createState(false)
  const [prog, setProg] = createState(0)
  const [positionLabel, setPositionLabel] = createState("")
  const [durationLabel, setDurationLabel] = createState("")
  const [hasProgress, setHasProgress] = createState(false)
  const [hasPlayer, setHasPlayer] = createState(false)
  const [cover, setCover] = createState("")
  const [playerIndex, setPlayerIndex] = createState(0)
  const [numPlayers, setNumPlayers] = createState(0)
  const [playerName, setPlayerName] = createState("")
  const [coverAccent, setCoverAccent] = createState(ACENTO_MEDIA_PREDETERMINADO)
  const [trackId, setTrackIdState] = createState<string | null>(null)
  const [isAdState, setIsAd] = createState(false)
  const [liked, setLiked] = createState(false)
  const [likeVisible, setLikeVisible] = createState(false)
  const [canLike, setCanLike] = createState(false)
  // Dónde suena (Este PC / el móvil / unos altavoces…), junto al nombre de la app.
  // La regla es la misma de «Sonando» en Orion: `servicios/multimedia/dispositivoActual.ts`.
  const [dispositivo, setDispositivo] = createState<DispositivoReproduccion | null>(null)
  let lastQueriedId: string | null = null

  const playerGlyph = new Gtk.Label({
    cssClasses: ["qs-media-app-glyph"],
    visible: false,
    valign: Gtk.Align.CENTER,
  })

  const playerIcon = new Gtk.Image({
    iconName: "audio-x-generic-symbolic",
    pixelSize: 14,
    cssClasses: ["qs-media-app-icon"],
    valign: Gtk.Align.CENTER,
  })

  const playerAppIcon = new Gtk.Box({
    valign: Gtk.Align.CENTER,
    marginBottom: 6,
  })
  playerAppIcon.append(playerGlyph)
  playerAppIcon.append(playerIcon)

  const resolverIconoReproductor = (player: any): Gio.Icon | null => {
    const entry = String(player.entry || "").trim()
    const busId = String(player.bus_name || "")
      .replace(/^org\.mpris\.MediaPlayer2\./i, "")
      .replace(/\.instance[^.]*$/i, "")
    const identity = String(player.identity || "")
    // El índice compartido ya cachea Gio.AppInfo y se invalida cuando cambian las
    // aplicaciones instaladas; evitar otro recorrido y otra caché por monitor.
    return obtenerEntradaEscritorio({ class: entry, initialClass: busId })?.icono
      ?? obtenerEntradaEscritorio({ class: identity })?.icono
      ?? null
  }

  // El corazón solo necesita credenciales: "Me gusta" también funciona en cuentas
  // free. Se resuelve una vez (async) y se cachea aquí para leerlo síncronamente en
  // update(); si la API niega la biblioteca, `isLiked` responde `denied` y se oculta.
  let desmontado = false
  Spotify.isConfigured().then((configurado) => {
    if (desmontado) return
    setCanLike(configurado)
    update()
  })
  // Vincular o desvincular la cuenta desde Ajustes mientras Quick Settings ya existe
  // (hay uno por monitor) tiene que mostrar u ocultar el corazón sin reiniciar AGS.
  const soltarVinculo = spotifyVinculado.subscribe(() => {
    if (desmontado) return
    setCanLike(spotifyVinculado.get())
    update()
  })

  let currentP: any = null
  let mediaContentWidget: Gtk.Widget | null = null
  let switchingPlayer = false
  const fallbackLengths = new Map<string, number>()
  const pendingLengthQueries = new Set<string>()
  const lengthQueryAttempts = new Map<string, number>()
  const primedFirefoxTracks = new Set<string>()

  const temporizadoresTransitorios = new Set<number>()
  let duracionActual: number | null = null

  // ── Arrastre de la cabeza de reproducción ───────────────────────────────────
  // `puedeBuscar` se refresca en cada sondeo desde `can_seek`; sin él el tirador
  // se ofrecería también en fuentes que no admiten Seek (radios, streams en vivo).
  // Se trata `undefined` como "sí": hay reproductores que no publican la propiedad
  // y sí obedecen SetPosition, y esconder el tirador ahí sería peor que intentarlo.
  let puedeBuscar = false
  let arrastrando = false
  // `progressArea` se construye más abajo (con el resto del lienzo de ondas) y
  // `update()` ya ha corrido para entonces: la petición de repintado va por esta
  // indirección para no leer la constante antes de su inicialización.
  let repintarProgreso: () => void = () => {}
  let fraccionArrastre = 0
  let hoverProgreso = false
  // Tras un Seek el reproductor tarda en publicar la nueva posición (hasta el
  // siguiente tick de 1 s). Sin esta gracia el sondeo devolvía la posición VIEJA y
  // la barra saltaba hacia atrás un instante antes de aterrizar donde se soltó.
  let posicionBuscada: number | null = null
  let buscadaHastaUs = 0
  const SEEK_GRACIA_US = 1_500_000
  const SEEK_TOLERANCIA_S = 1.5

  /** Actualiza solo los datos que avanzan con el tiempo; es la única ruta sondeada. */
  const actualizarPosicion = () => {
    const p = currentP
    if (!p || duracionActual === null) {
      if (puedeBuscar) { puedeBuscar = false; repintarProgreso() }
      arrastrando = false
      posicionBuscada = null
      setHasProgress(false)
      setProg(0)
      setPositionLabel("")
      setDurationLabel("")
      return
    }

    const buscableAhora = p.can_seek !== false
    if (buscableAhora !== puedeBuscar) { puedeBuscar = buscableAhora; repintarProgreso() }

    // Mientras el dedo está en la barra la fuente de verdad es el gesto, no el
    // reproductor: dejar entrar el sondeo aquí haría vibrar el tirador bajo el ratón.
    if (arrastrando) return

    const posicion = safeMediaPosition(p.position, duracionActual)
    if (posicionBuscada !== null) {
      const llego = Math.abs(posicion - posicionBuscada) <= SEEK_TOLERANCIA_S
      if (llego || GLib.get_monotonic_time() > buscadaHastaUs) posicionBuscada = null
      else return
    }
    setHasProgress(true)
    setProg(posicion / duracionActual)
    setPositionLabel(formatMediaTime(posicion))
    setDurationLabel(formatMediaTime(duracionActual))
  }

  /** Lleva la reproducción a `fraccion` (0..1) de la pista. */
  const buscarEnPista = (fraccion: number) => {
    const p = currentP
    if (!p || duracionActual === null || duracionActual <= 0) return
    const destino = Math.max(0, Math.min(duracionActual, fraccion * duracionActual))
    try { p.position = destino } catch (_) { return }
    posicionBuscada = destino
    buscadaHastaUs = GLib.get_monotonic_time() + SEEK_GRACIA_US
    setProg(destino / duracionActual)
    setPositionLabel(formatMediaTime(destino))
  }

  /** Recalcula la duración únicamente cuando cambia el estado MPRIS o el jugador. */
  const actualizarDuracion = () => {
    const p = currentP
    if (!p) {
      duracionActual = null
      actualizarPosicion()
      return
    }

    let duracionMprisCruda: unknown = null
    try { duracionMprisCruda = p.get_meta?.("mpris:length")?.deep_unpack?.() } catch (_) {}

    const claveProgreso = `${p.bus_name || ""}\0${p.trackid || ""}\0${p.title || ""}`
    const duracionDirecta = resolveMediaLengthSeconds(p.length, duracionMprisCruda)
    duracionActual = duracionDirecta ?? fallbackLengths.get(claveProgreso) ?? null

    if (duracionActual !== null) {
      actualizarPosicion()
      return
    }

    actualizarPosicion()

    // Un directo SÍ publica duración, solo que imposible (un Int64 gigante). No
    // hay nada que recuperar: los rodeos de abajo buscan un `mpris:length` que
    // aún no ha llegado, y aquí ya llegó. Insistir costaría un Pause+Play en
    // Firefox — un corte de audio real — por cada retransmisión.
    if (isLiveStreamLength(p.length, duracionMprisCruda)) return

    const esFirefox = String(p.bus_name || "").toLowerCase().includes("firefox")
    const puedePrepararFirefox = esFirefox
      && quickSettingsVisible.get()
      && obtenerEstadoReproductor(p)?.reproduciendo === true
      && p.can_pause
      && p.can_play
      && !primedFirefoxTracks.has(claveProgreso)

    if (puedePrepararFirefox) {
      primedFirefoxTracks.add(claveProgreso)
      if (prepararDuracionFirefox(p.bus_name)) {
        const idTemporizador = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
          temporizadoresTransitorios.delete(idTemporizador)
          if (!desmontado && currentP === p) actualizarDuracion()
          return GLib.SOURCE_REMOVE
        })
        temporizadoresTransitorios.add(idTemporizador)
        return
      }
    }

    // Astal puede conservar Metadata vacío al registrar Firefox. Consultamos la
    // fuente MPRIS real con un límite corto y cacheamos la duración encontrada.
    const intentos = lengthQueryAttempts.get(claveProgreso) ?? 0
    if (intentos >= 3 || pendingLengthQueries.has(claveProgreso)) return

    if (!p.bus_name) return
    lengthQueryAttempts.set(claveProgreso, intentos + 1)
    pendingLengthQueries.add(claveProgreso)
    leerDuracionPublicada(p.bus_name)
      .then((salida) => {
        if (desmontado) return
        const duracionAlternativa = resolveMediaLengthSeconds(0, salida.trim())
        if (duracionAlternativa !== null) {
          fallbackLengths.set(claveProgreso, duracionAlternativa)
          while (fallbackLengths.size > 32) {
            const masAntigua = fallbackLengths.keys().next().value
            if (masAntigua === undefined) break
            fallbackLengths.delete(masAntigua)
          }
        }
        pendingLengthQueries.delete(claveProgreso)
        if (duracionAlternativa !== null && currentP === p) actualizarDuracion()
      })
      .catch(() => pendingLengthQueries.delete(claveProgreso))
  }

  /** Metadatos y reproducción llegan por señales desde el servicio MPRIS único. */
  const update = () => {
    const players = reproductoresMultimedia.get()
    setNumPlayers(players.length)
    if (players.length === 0) {
      currentP = null
      duracionActual = null
      setHasPlayer(false)
      actualizarPosicion()
      return
    }

    let idx = playerIndex.get()
    if (idx >= players.length) {
      idx = 0
      setPlayerIndex(0)
    }

    const p = players[idx]
    if (!p) {
      currentP = null
      duracionActual = null
      setHasPlayer(false)
      actualizarPosicion()
      return
    }

    const estado = obtenerEstadoReproductor(p)
    if (!estado) return
    currentP = p
    setHasPlayer(true)
    setDispositivo(describirDispositivo(estado))
    const rawTrackId = estado.trackIdCrudo
    const ad = estado.esAnuncio
    const id = Spotify.parseTrackId(rawTrackId)
    const esSpotify = estado.esSpotify
    setIsAd(ad)
    setTitle(estado.titulo)
    setArtist(estado.artista)

    setLikeVisible(esSpotify && canLike.get() && !ad && id !== null)

    // Consultar "liked" solo al CAMBIAR de track (no en cada tick de 1 s).
    if (!ad && id && canLike.get()) {
      if (id !== lastQueriedId) {
        lastQueriedId = id
        setTrackIdState(id)
        Spotify.isLiked(id).then((estado) => {
          if (desmontado || lastQueriedId !== id) return
          if (estado === "denied") {
            setCanLike(false)
            setLikeVisible(false)
            return
          }
          if (estado !== "unavailable") setLiked(estado === "liked")
        })
      }
    } else {
      lastQueriedId = null
    }

    setIsPlaying(estado.reproduciendo)
    setCover(estado.caratula)
    setPlayerName(p.identity || p.bus_name.split(".").pop() || "Player")
    const entry = String(p.entry || "").replace(/\.desktop$/i, "")
    const busId = String(p.bus_name || "")
      .replace(/^org\.mpris\.MediaPlayer2\./i, "")
      .replace(/\.instance[^.]*$/i, "")
    const identity = String(p.identity || "")
    const glyph = getIcon(entry, busId, p.bus_name, identity, identity.replace(/\s+/g, "-"))

    if (glyph) {
      playerGlyph.set_label(glyph)
      playerGlyph.set_visible(true)
      playerIcon.set_visible(false)
    } else {
      const appIcon = resolverIconoReproductor(p)
      if (appIcon) playerIcon.set_from_gicon(appIcon)
      else playerIcon.set_from_icon_name("audio-x-generic-symbolic")
      playerGlyph.set_visible(false)
      playerIcon.set_visible(true)
    }
    actualizarDuracion()
  }

  const switchPlayer = (step: -1 | 1) => {
    const players = reproductoresMultimedia.get()
    if (players.length <= 1 || switchingPlayer) return

    const widget = mediaContentWidget
    if (!widget) {
      setPlayerIndex((playerIndex.get() + step + players.length) % players.length)
      update()
      return
    }

    switchingPlayer = true
    const direction = step > 0 ? "next" : "prev"
    const exitClass = `switch-out-${direction}`
    const enterClass = `switch-enter-${direction}`
    widget.add_css_class(exitClass)

    const idSalida = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 110, () => {
      temporizadoresTransitorios.delete(idSalida)
      if (desmontado) return GLib.SOURCE_REMOVE
      const currentPlayers = reproductoresMultimedia.get()
      if (currentPlayers.length > 1) {
        setPlayerIndex((playerIndex.get() + step + currentPlayers.length) % currentPlayers.length)
        update()
      }

      // Coloca el nuevo contenido, todavía invisible, al lado opuesto. Un frame
      // después retiramos la clase para que la transición base lo lleve al centro.
      widget.remove_css_class(exitClass)
      widget.add_css_class(enterClass)
      const idEntrada = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
        temporizadoresTransitorios.delete(idEntrada)
        if (desmontado) return GLib.SOURCE_REMOVE
        widget.remove_css_class(enterClass)
        const idFin = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 130, () => {
          temporizadoresTransitorios.delete(idFin)
          switchingPlayer = false
          return GLib.SOURCE_REMOVE
        })
        temporizadoresTransitorios.add(idFin)
        return GLib.SOURCE_REMOVE
      })
      temporizadoresTransitorios.add(idEntrada)
      return GLib.SOURCE_REMOVE
    })
    temporizadoresTransitorios.add(idSalida)
  }

  const nextPlayer = () => switchPlayer(1)
  const prevPlayer = () => switchPlayer(-1)

  const focusPlayerWindow = () => {
    const player = reproductoresMultimedia.get()[playerIndex.get()]
    const client = findMediaClient(player, hypr.get_clients?.() ?? [])
    if (!client?.address) return

    closeAllPanels()
    void enfocarVentana(String(client.address))
  }

  // Se retira el sondeo de posición al cerrar el panel para que no despierte el bucle principal.
  update()
  let mediaTimer: number | null = null
  const cancelarRevision = revisionMultimedia.subscribe(update)
  const cancelarConnect = connectSpotify.subscribe(update)
  // Con el panel abierto se pide el dispositivo de Spotify Connect (sin sondeo: ver
  // `dispositivoActual.ts`); al cerrarlo se suelta.
  let soltarDispositivo: (() => void) | null = quickSettingsVisible.get() ? pedirDispositivo() : null
  const cancelarVisibilidad = quickSettingsVisible.subscribe(() => {
    if (quickSettingsVisible.get()) soltarDispositivo ??= pedirDispositivo()
    else { soltarDispositivo?.(); soltarDispositivo = null }
    if (quickSettingsVisible.get()) {
      update()
      if (mediaTimer === null) {
        mediaTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
          actualizarPosicion()
          return GLib.SOURCE_CONTINUE
        })
      }
    } else if (mediaTimer !== null) {
      GLib.source_remove(mediaTimer)
      mediaTimer = null
    }
  })

  // Fondo con Gtk.Picture (el background-image CSS no renderiza en este contenedor).
  const coverPicture = new Gtk.Picture()
  coverPicture.set_content_fit(Gtk.ContentFit.COVER)
  coverPicture.set_can_shrink(true)
  coverPicture.set_hexpand(true)
  coverPicture.set_vexpand(true)
  // Acaba 1 px antes que la tarjeta, bajo su filo: a escala fraccional el borde cae a mitad de un
  // píxel, GTK recorta portada y filtro por separado y asomaba una línea de portada sin oscurecer.
  coverPicture.set_margin_bottom(1)

  // La Picture propaga el tamaño natural de la imagen (grande) y desbordaba la tarjeta.
  // Un ScrolledWindow con propagate_natural_height=false + min/max_content_height
  // CORTA la altura del fondo pase lo que pase con la imagen. Es el hijo principal
  // del Overlay; así el Overlay no puede crecer más que la tarjeta.
  // 94 hasta que las ondas pidieron aire: el bloque de metadatos subió 5 px y el pie
  // (barra, ondas, botones y tiempos) bajó 3, y la tarjeta NO tenía holgura — medido
  // con `grim`, el contenido ocupaba los 94 justos, así que crece con ellos. Tiene
  // que ir a la par que el `min-height` de `.qs-media` en `_ajustes-rapidos.scss`: aquí es el
  // alto que se pide al contenido y a los DrawingArea del fondo (filtro y scrim).
  const CARD_H = 108
  // Tope del natural de la app y del dispositivo, que comparten fila con el
  // paginador en los 282 px útiles de la tarjeta; si no caben, la elipsis recorta.
  // 20 caracteres a 8 px ≈ 108 px, o sea ~40 % del ancho útil. La app puede
  // llegar a 30 (≈160 px): el `centerbox` desplaza el paginador antes de recortarla.
  const MEDIA_SOURCE_MAX_CHARS = 20
  const MEDIA_APP_MAX_CHARS = 30
  // El contenido útil de la tarjeta son 282 px. Sin este tope, el tamaño natural
  // de una etiqueta larga se propaga al Overlay antes de que `ellipsize` actúe.
  const MEDIA_METADATA_MAX_CHARS = 42
  const MEDIA_TIME_MAX_CHARS = 10
  const bgCap = new Gtk.ScrolledWindow()
  bgCap.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.NEVER)
  bgCap.set_propagate_natural_height(false)
  bgCap.set_min_content_height(CARD_H)
  bgCap.set_max_content_height(CARD_H)
  bgCap.set_hexpand(true)
  bgCap.set_child(coverPicture)
  const applyCover = () => {
    const c = cover.get()
    // Los anuncios SÍ pintan carátula si Spotify la publica; si no hay imagen,
    // cover queda "" y cae al fondo base como antes.
    if (!c || c.startsWith("http")) { coverPicture.set_paintable(null); return }
    const path = c.startsWith("file://") ? c.slice(7) : c
    try {
      // El fondo conserva la resolución original; el color sale de la lectura reducida
      // y memorizada por ruta de `semillaDeCaratula` (la misma que usa Orion). Si la
      // imagen no se puede leer, el acento se queda como estaba.
      coverPicture.set_paintable(Gdk.Texture.new_for_pixbuf(GdkPixbuf.Pixbuf.new_from_file(path)))
      // Se guarda la semilla cruda; cada sitio de dibujo saca sus tonos con `tonosDeAcento`.
      setCoverAccent(semillaDeCaratula(path))
    } catch (_) { coverPicture.set_paintable(null) }
  }
  const cancelarCaratula = cover.subscribe(applyCover)
  const cancelarAnuncioCaratula = isAdState.subscribe(applyCover)
  applyCover()

  // bgCap es una Picture/ScrolledWindow (textura) y coverScrim es un
  // Gtk.DrawingArea (superficie cairo): a escala fraccional (p. ej. 1.25) cada
  // una redondea su alto físico por su cuenta, y aunque pidan el mismo CARD_H
  // pueden acabar 1px más cortas que el fondo que deben cubrir. cr.paint() ya
  // cubre TODO el clip del DrawingArea, pero no puede pintar fuera de él — así
  // que se les añade un margen inferior negativo (`.qs-media-bleed` en
  // estilos/_ajustes-rapidos.scss, fuera del clamp ≥0 de la propiedad margin-bottom de
  // GtkWidget) para que sobresalgan por abajo; el `overflow: HIDDEN` de
  // `.qs-media` recorta ese sobrante.
  const coverScrim = new Gtk.DrawingArea()
  coverScrim.set_can_target(false)
  coverScrim.set_halign(Gtk.Align.FILL)
  coverScrim.set_valign(Gtk.Align.FILL)
  coverScrim.set_hexpand(true)
  coverScrim.set_vexpand(true)
  coverScrim.set_content_width(1)
  coverScrim.set_content_height(CARD_H)
  coverScrim.add_css_class("qs-media-bleed")
  coverScrim.set_draw_func((_area, cr, width, height) => {
    if (!cover.get()) return
    // El filtro de One UI es NEGRO, no tiñe del color de la carátula: medido comparando cuatro
    // portadas originales con su captura, las cuatro dan el mismo mapa. Deja pasar la mitad de
    // la luz en el centro de arriba y cae hacia los lados y hacia abajo; es (casi) el producto de
    // estos dos degradados. Cada parada es [posición, luz que pasa].
    const oscurecer = (x: number, y: number, paradas: [number, number][]) => {
      const grad = new (cairo as any).LinearGradient(0, 0, x, y)
      for (const [en, luz] of paradas) grad.addColorStopRGBA(en, 0, 0, 0, 1 - luz)
      cr.setSource(grad)
      cr.paint()
    }
    try {
      oscurecer(0, height, [[0, 0.5], [0.23, 0.49], [0.38, 0.46], [0.57, 0.4], [0.92, 0.19], [1, 0.15]])
      oscurecer(width, 0, [[0, 0.5], [0.06, 0.53], [0.2, 0.64], [0.35, 0.87], [0.5, 1],
        [0.65, 0.9], [0.8, 0.67], [0.94, 0.53], [1, 0.5]])
    } catch (_) {
      // Fallback si el binding de GJS no expone LinearGradient: scrim plano.
      cr.setSourceRGBA(0, 0, 0, 0.7)
      cr.paint()
    }
  })
  const queueCoverScrim = () => coverScrim.queue_draw()
  const cancelarScrimCaratula = cover.subscribe(queueCoverScrim)
  const cancelarScrimAnuncio = isAdState.subscribe(queueCoverScrim)

  // La barra de progreso ocupa los 4 px de abajo; el resto del área lo llenan las
  // ondas (`componentes/ondasProgreso.ts`), que salen de ella hacia arriba dentro del tramo
  // ya reproducido. La más alta llega a ~13 px; a partir de ~13,5 pisaría la línea del artista.
  // El alto pedido (20) NO lo paga el layout: `.qs-media-progress-ondas` lo devuelve
  // con un margen superior negativo (ver `_ajustes-rapidos.scss`).
  const PROGRESO_ALTO = 20
  const PROGRESO_BARRA = 4
  // El tirador de arrastre es un círculo CENTRADO en la barra: su mitad inferior
  // cae por debajo de los 4 px de la barra, que antes era el borde del lienzo — ahí
  // GTK lo recortaba y se veía medio círculo plano. Se pide esa holgura extra de
  // alto y `.qs-media-progress-ondas` la devuelve con un margen inferior negativo
  // (igual que ya hacía arriba con las ondas), así el layout de la tarjeta no cambia.
  const TIRADOR_R = 5.5
  const TIRADOR_R_ACTIVO = 6.5
  const PROGRESO_HOLGURA = Math.ceil(TIRADOR_R_ACTIVO - PROGRESO_BARRA / 2)
  // La capa más rápida va a ~86 px/s: a 30 fps avanzaba casi 3 px por frame y se veía a saltos.
  const ONDA_FPS = 60
  const ONDA_FPS_AHORRO = 30

  let tiempoOndas = 0
  // 0 = ondas planas, 1 = amplitud completa. Se cruza en vez de conmutarse para que
  // pausar no dé un salto.
  let energiaOndas = 0
  let ultimoFrameOndas = 0
  let acumuladoOndas = 0
  let idTickOndas: number | null = null

  const progressArea = new Gtk.DrawingArea()
  progressArea.set_hexpand(true)
  progressArea.set_content_width(1)
  progressArea.set_content_height(PROGRESO_ALTO + PROGRESO_HOLGURA)
  progressArea.add_css_class("qs-media-progress-ondas")
  progressArea.set_draw_func((_area, cr, width, height) => {
    const barHeight = PROGRESO_BARRA
    const radius = Math.min(barHeight / 2, 3)
    const drawRoundRect = (x: number, y: number, w: number, h: number) => {
      const r = Math.min(radius, w / 2, h / 2)
      cr.newPath()
      cr.arc(x + w - r, y + r, r, -Math.PI / 2, 0)
      cr.arc(x + w - r, y + h - r, r, 0, Math.PI / 2)
      cr.arc(x + r, y + h - r, r, Math.PI / 2, Math.PI)
      cr.arc(x + r, y + r, r, Math.PI, 1.5 * Math.PI)
      cr.closePath()
    }

    // La barra se ancla ABAJO —lo que hay por encima es el lienzo de las ondas, y
    // centrarla las dejaría sin sitio— pero por debajo se reserva `PROGRESO_HOLGURA`
    // para la mitad inferior del tirador.
    const y = Math.max(0, height - barHeight - PROGRESO_HOLGURA)
    // Clara, como en One UI: sobre una oscura no se distinguiría la barra azul marino de las
    // carátulas sin color. El aro blanco del tirador está por lo mismo.
    drawRoundRect(0, y, width, barHeight)
    cr.setSourceRGBA(1, 1, 1, 0.39)
    cr.fill()

    const tonos = tonosDeAcento(coverAccent.get())
    const [r, g, b] = tonos.acento

    // El tirador se pinta SIEMPRE al final, encima de las ondas, y por eso vive en
    // una función: sin relleno se sale antes y debe seguir viéndose la cabeza.
    const pintarTirador = () => {
      if (!puedeBuscar) return
      const radio = arrastrando || hoverProgreso ? TIRADOR_R_ACTIVO : TIRADOR_R
      // Centro acotado a los bordes: en 0 % y en 100 % el círculo quedaría medio
      // fuera del lienzo y GTK lo recortaría en plano.
      const cx = Math.max(radio, Math.min(width - radio, fillW))
      const cy = y + barHeight / 2
      cr.newPath()
      cr.arc(cx, cy, radio, 0, 2 * Math.PI)
      cr.setSourceRGBA(1, 1, 1, 1)
      cr.fill()
      cr.newPath()
      cr.arc(cx, cy, radio - 1.5, 0, 2 * Math.PI)
      cr.setSourceRGBA(r / 255, g / 255, b / 255, 1)
      cr.fill()
    }

    const fraccion = arrastrando ? fraccionArrastre : prog.get()
    const fillW = Math.max(0, Math.min(width, width * fraccion))
    if (fillW <= 0) { pintarTirador(); return }
    if (energiaOndas >= 0.004) {
      pintarOndasProgreso(cr, fillW, y, barHeight, tiempoOndas, energiaOndas, tonos.ondas)
    }
    drawRoundRect(0, y, fillW, barHeight)
    cr.setSourceRGBA(r / 255, g / 255, b / 255, 1)
    cr.fill()

    pintarTirador()
  })
  const queueProgress = () => progressArea.queue_draw()
  repintarProgreso = queueProgress

  // ── Arrastre / clic para buscar en la pista ─────────────────────────────────
  // El gesto de arrastre cubre también el clic simple: GTK emite `drag-begin` y
  // `drag-end` con desplazamiento 0, así que pulsar en un punto salta a él sin
  // necesidad de un `GestureClick` aparte.
  const fraccionEnX = (x: number): number => {
    const ancho = progressArea.get_width()
    if (ancho <= 0) return 0
    return Math.max(0, Math.min(1, x / ancho))
  }

  const previsualizarArrastre = (fraccion: number) => {
    fraccionArrastre = fraccion
    if (duracionActual !== null) setPositionLabel(formatMediaTime(fraccion * duracionActual))
    progressArea.queue_draw()
  }

  let inicioArrastreX = 0
  const gestoBusqueda = new Gtk.GestureDrag()
  gestoBusqueda.set_button(Gdk.BUTTON_PRIMARY)
  gestoBusqueda.connect("drag-begin", (_g: any, x: number) => {
    if (!puedeBuscar || duracionActual === null) return
    inicioArrastreX = x
    arrastrando = true
    previsualizarArrastre(fraccionEnX(x))
  })
  gestoBusqueda.connect("drag-update", (_g: any, dx: number) => {
    if (!arrastrando) return
    previsualizarArrastre(fraccionEnX(inicioArrastreX + dx))
  })
  gestoBusqueda.connect("drag-end", (_g: any, dx: number) => {
    if (!arrastrando) return
    const fraccion = fraccionEnX(inicioArrastreX + dx)
    // Se suelta el arrastre ANTES de buscar: `buscarEnPista` publica la posición
    // nueva en `prog`, y con la bandera aún puesta el dibujo seguiría leyendo
    // `fraccionArrastre` y el sondeo siguiente no podría corregir nada.
    arrastrando = false
    buscarEnPista(fraccion)
    progressArea.queue_draw()
  })
  progressArea.add_controller(gestoBusqueda)

  const punteroProgreso = new Gtk.EventControllerMotion()
  punteroProgreso.connect("enter", () => { hoverProgreso = true; progressArea.queue_draw() })
  punteroProgreso.connect("leave", () => { hoverProgreso = false; progressArea.queue_draw() })
  progressArea.add_controller(punteroProgreso)

  const frameOndas = (_widget: any, reloj: any): boolean => {
    const ahoraUs = reloj.get_frame_time()
    const transcurrido = ultimoFrameOndas ? (ahoraUs - ultimoFrameOndas) / 1e6 : 1 / 60
    ultimoFrameOndas = ahoraUs
    acumuladoOndas += Math.min(0.1, transcurrido)
    // Con 2 ms de margen: los frames no caen clavados y, sin él, una pantalla de 60 Hz se
    // quedaría justo por debajo del intervalo y pintaría a 30.
    if (acumuladoOndas < 1 / topeFps(powerSaveActive.get() ? ONDA_FPS_AHORRO : ONDA_FPS) - 0.002) return true
    const delta = acumuladoOndas
    acumuladoOndas = 0
    tiempoOndas += delta

    const objetivo = isPlaying.get() ? 1 : 0
    energiaOndas += (objetivo - energiaOndas) * (1 - Math.exp(-delta / 0.24))
    progressArea.queue_draw()

    if (objetivo === 0 && energiaOndas < 0.004) {
      energiaOndas = 0
      progressArea.queue_draw()
      idTickOndas = null
      return false
    }
    return true
  }

  // El reloj de frames solo vive con el panel abierto y con la barra a la vista: es
  // el mismo criterio que ya usan el temporizador de posición y `OndaSpotify`.
  const sincronizarOndas = () => {
    const necesario = quickSettingsVisible.get() && hasProgress.get()
      && (isPlaying.get() || energiaOndas > 0)
    if (necesario && idTickOndas === null) {
      ultimoFrameOndas = 0
      acumuladoOndas = 0
      idTickOndas = progressArea.add_tick_callback(frameOndas)
    } else if (!necesario && idTickOndas !== null) {
      progressArea.remove_tick_callback(idTickOndas)
      idTickOndas = null
      // Sin frames que la crucen, la energía tiene que caer de golpe: si no, al
      // reabrir el panel las ondas reaparecerían con la amplitud congelada.
      if (!isPlaying.get()) energiaOndas = 0
    }
  }

  const cancelarProgreso = prog.subscribe(queueProgress)
  const cancelarProgresoAcento = coverAccent.subscribe(queueProgress)
  const cancelarOndasReproduccion = isPlaying.subscribe(sincronizarOndas)
  const cancelarOndasProgreso = hasProgress.subscribe(sincronizarOndas)
  const cancelarOndasPanel = quickSettingsVisible.subscribe(sincronizarOndas)
  sincronizarOndas()

  const mediaContent = (
    <box
      orientation={Gtk.Orientation.VERTICAL}
      spacing={4}
      hexpand
      heightRequest={CARD_H}
      cssClasses={["qs-media-content"]}
      $={(self) => { mediaContentWidget = self }}
    >
      {/* Origen a la izquierda, paginador en el centro de la fila y dispositivo a la derecha. */}
      <centerbox cssClasses={["qs-media-switcher-row"]}>
        <box $type="start" spacing={4} halign={Gtk.Align.START}>
          {playerAppIcon}
          <label
            cssClasses={["qs-media-source"]}
            label={playerName}
            xalign={0}
            ellipsize={3}
            maxWidthChars={MEDIA_APP_MAX_CHARS}
          />
        </box>
        <box
          $type="center"
          spacing={6}
          valign={Gtk.Align.CENTER}
          visible={numPlayers((n) => n > 1)}
        >
          <button cssClasses={["qs-media-btn"]} valign={Gtk.Align.CENTER} onClicked={prevPlayer}>
            <label label="󰅁" />
          </button>
          {/* Un círculo por reproductor; el relleno marca el activo. */}
          <label
            cssClasses={["qs-media-count"]}
            label={createComputed([playerIndex, numPlayers], (i, n) =>
              Array.from({ length: n }, (_, k) => (k === i ? "●" : "○")).join(" "))}
            halign={Gtk.Align.CENTER}
          />
          <button cssClasses={["qs-media-btn"]} valign={Gtk.Align.CENTER} onClicked={nextPlayer}>
            <label label="󰅂" />
          </button>
        </box>
        {/* Dónde suena, en el extremo derecho de la fila. */}
        <box
          $type="end"
          spacing={6}
          halign={Gtk.Align.END}
          valign={Gtk.Align.CENTER}
          cssClasses={["qs-media-dispositivo"]}
          visible={dispositivo((d) => d !== null)}
        >
          <label cssClasses={["qs-media-dispositivo-glifo"]} label={dispositivo((d) => d?.glifo ?? "")} />
          <label
            cssClasses={["qs-media-source"]}
            label={dispositivo((d) => d?.nombre ?? "")}
            xalign={0}
            ellipsize={3}
            maxWidthChars={MEDIA_SOURCE_MAX_CHARS}
          />
        </box>
      </centerbox>

      <box spacing={10} vexpand valign={Gtk.Align.CENTER} cssClasses={["qs-media-meta"]}>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={2} hexpand valign={Gtk.Align.CENTER}>
          <label
            cssClasses={["qs-media-title"]}
            label={title}
            hexpand
            halign={Gtk.Align.FILL}
            xalign={0}
            ellipsize={3}
            maxWidthChars={MEDIA_METADATA_MAX_CHARS}
          />
          <label
            cssClasses={["qs-media-artist"]}
            label={artist}
            hexpand
            halign={Gtk.Align.FILL}
            xalign={0}
            ellipsize={3}
            maxWidthChars={MEDIA_METADATA_MAX_CHARS}
          />
        </box>
      </box>
      <box orientation={Gtk.Orientation.VERTICAL} spacing={0} cssClasses={["qs-media-footer"]}>
        <box visible={hasProgress}>
          {progressArea}
        </box>
        {/* `centerbox` para que el corazón no entre en el centrado: el slot central
            lleva solo prev/play/next y queda centrado en toda la fila pase lo que pase
            a los lados. */}
        <centerbox valign={Gtk.Align.CENTER}>
          {/* Los dos tiempos van con `canTarget={false}` porque `.qs-media-time` lleva
              `margin-top: -3px` y esta fila se PRUEBA ANTES que la del progreso (GTK4
              recorre los hijos al revés al elegir destino): siendo alcanzables se
              tragaban la pulsación en los últimos píxeles de la barra y el arrastre no
              llegaba a empezar. No pierden nada: son texto sin interacción. */}
          <box $type="start" hexpand valign={Gtk.Align.CENTER}>
            <label
              cssClasses={["qs-media-time"]}
              label={positionLabel}
              canTarget={false}
              halign={Gtk.Align.START}
              hexpand
              marginEnd={10}
              ellipsize={3}
              maxWidthChars={MEDIA_TIME_MAX_CHARS}
            />
            <button
              cssClasses={["qs-media-btn", "qs-media-like"]}
              visible={likeVisible}
              halign={Gtk.Align.END}
              marginEnd={2}
              onClicked={() => {
                const id = trackId.get()
                if (!id) return
                const next = !liked.get()
                setLiked(next) // optimista
                Spotify.setLiked(id, next).then((ok) => {
                  if (!desmontado && !ok && trackId.get() === id) setLiked(!next)
                })
              }}
            >
              <label label={liked((v) => v ? "󰋑" : "󰋕")} />
            </button>
          </box>
          <box
            $type="center"
            spacing={2}
            halign={Gtk.Align.CENTER}
            valign={Gtk.Align.CENTER}
            cssClasses={["qs-media-controls"]}
          >
            <button cssClasses={["qs-media-btn"]} onClicked={() => {
              const p = reproductoresMultimedia.get()[playerIndex.get()]
              if (p) void cambiarPista(p.bus_name, "previous").catch(() => {})
            }}>
              <label label="󰒮" />
            </button>
            <button cssClasses={["qs-media-btn"]} onClicked={() => {
              const p = reproductoresMultimedia.get()[playerIndex.get()]
              if (p) p.play_pause()
            }}>
              <label label={isPlaying((v) => v ? "󰏤" : "󰐊")} />
            </button>
            <button cssClasses={["qs-media-btn"]} onClicked={() => {
              const p = reproductoresMultimedia.get()[playerIndex.get()]
              if (p) void cambiarPista(p.bus_name, "next").catch(() => {})
            }}>
              <label label="󰒭" />
            </button>
          </box>
          <label
            $type="end"
            cssClasses={["qs-media-time"]}
            label={durationLabel}
            canTarget={false}
            halign={Gtk.Align.END}
            valign={Gtk.Align.CENTER}
            marginStart={10}
            ellipsize={3}
            maxWidthChars={MEDIA_TIME_MAX_CHARS}
          />
        </centerbox>
      </box>
    </box>
  )

  onCleanup(() => {
    desmontado = true
    soltarVinculo()
    cancelarRevision()
    cancelarConnect()
    cancelarVisibilidad()
    soltarDispositivo?.()
    cancelarCaratula()
    cancelarAnuncioCaratula()
    cancelarScrimCaratula()
    cancelarScrimAnuncio()
    cancelarProgreso()
    cancelarProgresoAcento()
    cancelarOndasReproduccion()
    cancelarOndasProgreso()
    cancelarOndasPanel()
    if (idTickOndas !== null) {
      progressArea.remove_tick_callback(idTickOndas)
      idTickOndas = null
    }
    if (mediaTimer !== null) GLib.source_remove(mediaTimer)
    for (const id of temporizadoresTransitorios) GLib.source_remove(id)
    temporizadoresTransitorios.clear()
    pendingLengthQueries.clear()
  })

  return (
    <box
      cssClasses={["qs-media"]}
      visible={hasPlayer}
      overflow={Gtk.Overflow.HIDDEN}
    >
      <Gtk.GestureClick
        button={Gdk.BUTTON_SECONDARY}
        onReleased={focusPlayerWindow}
      />
      <Gtk.EventControllerScroll
        flags={Gtk.EventControllerScrollFlags.VERTICAL | Gtk.EventControllerScrollFlags.DISCRETE}
        onScroll={(_self, _dx, dy) => {
          if (numPlayers.get() <= 1 || dy === 0) return false
          if (dy > 0) nextPlayer()
          else prevPlayer()
          return true
        }}
      />
      <Gtk.Overlay $={(self: any) => {
        // coverScrim va en un Overlay INTERNO cuyo child principal
        // es bgCap, no en el externo junto a mediaContent: así su tamaño real
        // sale directamente de la asignación de bgCap en vez de duplicarla con
        // otra constante (CARD_H) que puede redondear distinto a escala
        // fraccional (p. ej. 1.25) y dejar sin cubrir la última fila del fondo.
        const bgOverlay = new Gtk.Overlay()
        bgOverlay.set_child(bgCap)
        bgOverlay.add_overlay(coverScrim)
        self.set_child(bgOverlay)
        self.add_overlay(mediaContent)
        self.set_measure_overlay(mediaContent, true)
      }} />
    </box>
  )
}
