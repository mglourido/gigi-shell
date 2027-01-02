// Volumen por app de las tarjetas de Inicio («Sonando» y «Jugando ahora»): el mismo volumen que la
// «mezcla de aplicaciones» de Quick Settings, pero solo el de UNA app. Los streams de esa app se
// buscan en AstalWp con el filtro que dé cada tarjeta; si hay varios (un navegador con dos
// pestañas sonando) el deslizador los mueve todos. Sin stream (la app aún no ha abierto audio, o
// suena en otro equipo) la fila no se ve, pero CONSERVA su sitio (opacidad, no `visible`): la
// tarjeta no puede cambiar de forma.
//
// Es un widget PERSISTENTE: los streams van y vienen sin rehacer la tarjeta, y no se destruye un
// deslizador mientras se arrastra.

import { onCleanup } from "ags"
import { Gtk, Gdk } from "ags/gtk4"
import TextoCentradoPorTinta from "../../../../../componentes/TextoCentradoPorTinta"
import conMarcaEnPista from "../../../../../componentes/conMarcaEnPista"
import GLib from "gi://GLib"
import type AstalWp from "gi://AstalWp"
import { obtenerAudioWirePlumber } from "../../../../../servicios/multimedia/wireplumber"
import { orionVisible } from "../../../state"
import {
  propsDeStream, nombreDeProps, clavePreset, audioPresets, setAudioPresets, guardarAudioPresets,
} from "../../../../../servicios/multimedia/presetsApps"
import { fijarVolumenEndpoint } from "../../../../../servicios/multimedia/escrituraVolumen"
import { vaciarArbol } from "../../../../../utilidades/vaciarWidget"
import { ajustarVolumen, VOLUMEN_MAX } from "../../../../../servicios/multimedia/volumenAmplificado"

export interface VolumenApp {
  /** La fila (icono + deslizador), lista para meter en la tarjeta. */
  fila: Gtk.Box
  /** Vuelve a buscar los streams de la app y a enlazar el deslizador. */
  enlazar: () => void
  /** ¿Se está arrastrando el deslizador? Quien lo reparenta o lo rehace debe esperar. */
  arrastrando: () => boolean
  /** Pide ejecutar `fn` al soltar el deslizador (la última petición es la que vale). */
  alSoltar: (fn: () => void) => void
}

/** `filtrar` recibe todos los streams de audio y devuelve los de la app de la tarjeta. */
export function crearVolumenApp(filtrar: (streams: any[]) => any[]): VolumenApp {
  const audioWp: AstalWp.Audio | null = obtenerAudioWirePlumber()

  const volumen = new Gtk.Scale({
    orientation: Gtk.Orientation.HORIZONTAL, cssClasses: ["fs-volumen"], widthRequest: 50,
    drawValue: false, valign: Gtk.Align.CENTER, hexpand: true,
  })
  volumen.set_range(0, VOLUMEN_MAX)
  volumen.set_increments(0.05, 0.1)
  // La marca del 100 % la dibuja `conMarcaEnPista` (más abajo), encima del relleno.

  // Globo con el porcentaje (solo el número) mientras se mueve el deslizador. Reutiliza el estilo
  // de los títulos flotantes de la barra (`popover.titulo-barra`). Se ve al cambiar el valor y se
  // esconde 700 ms después del último cambio.
  const globo = new Gtk.Popover({ autohide: false, hasArrow: false, position: Gtk.PositionType.TOP, cssClasses: ["titulo-barra"] })
  const etiquetaGlobo = new Gtk.Label()
  globo.set_child(etiquetaGlobo)
  globo.set_parent(volumen)
  // En `onCleanup`, no en `connect("destroy")`: esa señal sale al finalizar el deslizador, ya en
  // plena recogida de basura, donde GJS no ejecuta JS.
  onCleanup(() => globo.unparent())
  let temporizadorGlobo: number | null = null
  const esconderGlobo = () => {
    if (temporizadorGlobo !== null) { GLib.source_remove(temporizadorGlobo); temporizadorGlobo = null }
    globo.popdown()
  }
  function mostrarGlobo(v: number) {
    etiquetaGlobo.label = String(Math.round(v * 100))
    // El tirador recorre el ancho menos su propio diámetro (9 px en el CSS).
    const x = 4.5 + (volumen.get_width() - 9) * (v / VOLUMEN_MAX)
    globo.set_pointing_to(new Gdk.Rectangle({ x: Math.round(x), y: 0, width: 1, height: volumen.get_height() }))
    globo.popup()
    if (temporizadorGlobo !== null) GLib.source_remove(temporizadorGlobo)
    temporizadorGlobo = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 700, () => {
      temporizadorGlobo = null
      globo.popdown()
      return GLib.SOURCE_REMOVE
    })
  }
  // El glifo se centra por su tinta (los de Nerd Font desbordan su avance y en un `Gtk.Label`
  // salen más bajos que el deslizador). El contenedor corta la expansión del área.
  const iconoVolumen = TextoCentradoPorTinta({ texto: "󰕾" })
  const cajaIcono = new Gtk.Box({ cssClasses: ["fs-volumen-icono"], hexpand: false, vexpand: false, valign: Gtk.Align.CENTER })
  cajaIcono.append(iconoVolumen)
  const fila = new Gtk.Box({
    cssClasses: ["fs-fila-volumen"], spacing: 5, opacity: 0, canTarget: false,
    hexpand: true, valign: Gtk.Align.CENTER,
  })
  fila.append(cajaIcono)
  // La raya del 100 % va ENCIMA del relleno (un `Gtk.Overlay`, ver `conMarcaEnPista`): como marca
  // del degradado de la pista quedaba tapada en cuanto el volumen la pasaba. Cae en el medio.
  fila.append(conMarcaEnPista(volumen, 0.5, { tirador: 9 }))

  let streamsApp: any[] = []
  let manejadorVol: { s: any; id: number } | null = null
  let sincronizandoVol = false
  let ultimaEscrituraVol = 0

  // Mientras se arrastra, NADA externo toca el deslizador: ni los avisos del stream (que llegan
  // con retraso y devolvían el tirador a un valor anterior, «pillándolo») ni un `enlazar`. Y quien
  // lo reparenta no puede hacerlo a mitad de arrastre: GTK cancela el gesto y se «suelta» solo.
  // Se detecta con un `EventControllerLegacy` en CAPTURE, que mira los eventos de botón sin
  // reclamar nada. NO vale un `GestureDrag`: en cuanto el propio `Gtk.Scale` reclama el gesto, los
  // demás gestos de esa secuencia reciben `cancel` y la guarda se apagaba nada más pulsar.
  let arrastrando = false
  let alSoltarPendiente: (() => void) | null = null
  const terminarArrastre = () => {
    if (!arrastrando) return
    arrastrando = false
    // Lo que se ignoró mientras tanto (un cambio externo) se repone ahora.
    enlazarVolumen()
    const pendiente = alSoltarPendiente
    alSoltarPendiente = null
    pendiente?.()
  }
  const eventos = new Gtk.EventControllerLegacy()
  eventos.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
  eventos.connect("event", (_c, evento) => {
    switch (evento.get_event_type()) {
      case Gdk.EventType.BUTTON_PRESS:
      case Gdk.EventType.TOUCH_BEGIN:
        arrastrando = true
        break
      case Gdk.EventType.BUTTON_RELEASE:
      case Gdk.EventType.TOUCH_END:
      case Gdk.EventType.TOUCH_CANCEL:
        terminarArrastre()
        break
    }
    return false
  })
  volumen.add_controller(eventos)
  // Red de seguridad: si el botón se suelta fuera y nunca llega el evento, la guarda no puede
  // quedarse puesta para siempre.
  volumen.connect("unmap", () => { arrastrando = false })

  function pintarVolumen(v: number, delUsuario = false) {
    if (arrastrando && !delUsuario) return
    iconoVolumen.texto = v <= 0.001 ? "󰝟" : v < 0.5 ? "󰖀" : "󰕾"
    if (Math.abs(volumen.get_value() - v) < 0.005) return
    sincronizandoVol = true
    volumen.set_value(v)
    sincronizandoVol = false
  }

  function soltarVolumen() {
    if (manejadorVol) { try { manejadorVol.s.disconnect(manejadorVol.id) } catch (_) {} manejadorVol = null }
  }

  function enlazarVolumen() {
    soltarVolumen()
    // Cerrado no se enlaza nada: ni se recorren los streams ni se escucha el volumen de la app
    // (que cambia cada vez que alguien lo toca, en cualquier sitio). Se vuelve a enlazar al abrir.
    if (!orionVisible.get()) { streamsApp = []; return }
    streamsApp = audioWp ? filtrar(audioWp.get_streams() ?? []) : []
    const hayVolumen = streamsApp.length > 0
    fila.set_opacity(hayVolumen ? 1 : 0)
    fila.can_target = hayVolumen
    if (!hayVolumen) return
    const principal = streamsApp[0]
    pintarVolumen(principal.volume)
    // Cambios hechos desde fuera (la propia app, Quick Settings, pavucontrol). La guarda de 300 ms
    // es contra nuestro propio eco, como en Quick Settings.
    manejadorVol = {
      s: principal,
      id: principal.connect("notify::volume", () => {
        if (Date.now() - ultimaEscrituraVol < 300) return
        pintarVolumen(principal.volume)
      }),
    }
  }

  volumen.connect("value-changed", () => {
    if (sincronizandoVol || streamsApp.length === 0) return
    const v = ajustarVolumen(volumen.get_value())
    ultimaEscrituraVol = Date.now()
    for (const s of streamsApp) fijarVolumenEndpoint(s, v)
    pintarVolumen(v, true)
    mostrarGlobo(v)
    // Igual que el deslizador de Quick Settings: tocarlo es una decisión explícita y deja preset,
    // que es lo que hace que la app vuelva a sonar así mañana.
    const clave = clavePreset("speaker", nombreDeProps(propsDeStream(streamsApp[0])))
    const presets = { ...audioPresets.get(), [clave]: v }
    setAudioPresets(presets)
    guardarAudioPresets(presets)
  })

  // Altas y bajas de streams: solo mientras Orion está abierto. Las señales se conectan al abrir y
  // se sueltan al cerrar, junto con la del volumen.
  let senalesStreams: number[] = []
  const soltarSenales = () => {
    for (const id of senalesStreams) { try { audioWp?.disconnect(id) } catch (_) {} }
    senalesStreams = []
    soltarVolumen()
    streamsApp = []
    arrastrando = false
    esconderGlobo()
  }
  const bajaVisibilidad = orionVisible.subscribe(() => {
    if (!audioWp) return
    if (orionVisible.get()) {
      if (senalesStreams.length === 0) {
        senalesStreams = [
          audioWp.connect("stream-added", () => enlazarVolumen()),
          audioWp.connect("stream-removed", () => enlazarVolumen()),
        ]
      }
    } else {
      soltarSenales()
    }
  })
  // El monitor puede irse con Orion abierto. Y la fila se vacía aquí porque la tarjeta la saca mientras
  // no hay reproductor: descolgada, el vaciado de la ventana (`porMonitor.ts`) no la encuentra.
  onCleanup(() => { bajaVisibilidad(); soltarSenales(); vaciarArbol(fila) })

  return { fila, enlazar: enlazarVolumen, arrastrando: () => arrastrando, alSoltar: (fn) => { alSoltarPendiente = fn } }
}
