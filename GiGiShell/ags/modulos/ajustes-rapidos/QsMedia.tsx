import { Gtk, Gdk } from "ags/gtk4"
import { createState, createComputed, onCleanup } from "ags"
import { quickSettingsVisible, closeAllPanels } from "../../estado/shell"
import { obtenerGlifoAplicacion } from "../../servicios/aplicaciones/glifos"
import { obtenerEntradaEscritorio } from "../../servicios/aplicaciones/entradasEscritorio"
import { alternarReproduccion, cambiarPista } from "../../servicios/multimedia/controlReproductor"
import { cambiosDispositivo, describirDispositivo, pedirDispositivo } from "../../servicios/multimedia/dispositivoActual"
import type { DispositivoReproduccion } from "../../servicios/multimedia/dispositivoReproduccion"
import { identificadorAplicacionMpris, type MediaPlayerRef } from "../../servicios/multimedia/mediaClient"
import { obtenerEstadoReproductor, reproductoresMultimedia, revisionMultimedia } from "../../servicios/multimedia/mpris"
import { enfocarVentanaReproductor } from "../../servicios/multimedia/ventanaReproductor"
import { usarMeGustaSpotify } from "../../servicios/spotify/meGusta"
import { crearBarraProgreso } from "./reproductor/barraProgreso"
import { usarCarrusel } from "./reproductor/carrusel"
import { crearFondoCaratula } from "./reproductor/fondoCaratula"
import { usarProgreso } from "./reproductor/progreso"

// El alto acompaña al min-height de .qs-media.
const ALTO_TARJETA = 108
const MAX_CARACTERES_APP = 30
const MAX_CARACTERES_DISPOSITIVO = 20
const MAX_CARACTERES_METADATOS = 42
const MAX_CARACTERES_TIEMPO = 10

function crearIconoAplicacion() {
  const glifo = new Gtk.Label({
    cssClasses: ["qs-media-app-glyph"], visible: false, valign: Gtk.Align.CENTER,
  })
  const imagen = new Gtk.Image({
    iconName: "audio-x-generic-symbolic", pixelSize: 14,
    cssClasses: ["qs-media-app-icon"], valign: Gtk.Align.CENTER,
  })
  const icono = new Gtk.Box({ valign: Gtk.Align.CENTER, marginBottom: 6 })
  icono.append(glifo)
  icono.append(imagen)

  function actualizar(player: MediaPlayerRef) {
    const entrada = String(player.entry ?? "").trim()
    const bus = identificadorAplicacionMpris(player.bus_name)
    const identidad = String(player.identity ?? "")
    const caracter = obtenerGlifoAplicacion(
      entrada.replace(/\.desktop$/i, ""), bus, player.bus_name, identidad, identidad.replace(/\s+/g, "-"),
    )
    glifo.set_visible(!!caracter)
    imagen.set_visible(!caracter)
    if (caracter) {
      glifo.set_label(caracter)
      return
    }

    const iconoEscritorio = obtenerEntradaEscritorio({ class: entrada, initialClass: bus })?.icono
      ?? obtenerEntradaEscritorio({ class: identidad })?.icono
    if (iconoEscritorio) imagen.set_from_gicon(iconoEscritorio)
    else imagen.set_from_icon_name("audio-x-generic-symbolic")
  }

  return { icono, actualizar }
}

export default function QsMedia() {
  const [titulo, setTitulo] = createState("Sin reproducción")
  const [artista, setArtista] = createState("")
  const [reproduciendo, setReproduciendo] = createState(false)
  const [caratula, setCaratula] = createState("")
  const [indice, setIndice] = createState(0)
  const [nombreApp, setNombreApp] = createState("")
  const [dispositivo, setDispositivo] = createState<DispositivoReproduccion | null>(null)
  const total = reproductoresMultimedia((lista) => lista.length)
  const reproductorActual = () => reproductoresMultimedia.get()[indice.get()]
  const app = crearIconoAplicacion()
  const carrusel = usarCarrusel()
  const meGusta = usarMeGustaSpotify()
  const progreso = usarProgreso(quickSettingsVisible, reproduciendo)
  const { fondo, acento } = crearFondoCaratula(caratula, ALTO_TARJETA)
  const barraProgreso = crearBarraProgreso(progreso, acento, reproduciendo, quickSettingsVisible)

  function actualizarDispositivo() {
    setDispositivo(describirDispositivo(obtenerEstadoReproductor(reproductorActual())))
  }

  function actualizar() {
    if (indice.get() >= total.get()) setIndice(0)
    const reproductor = reproductorActual()
    const estado = obtenerEstadoReproductor(reproductor)
    meGusta.actualizar(estado)
    setDispositivo(describirDispositivo(estado))
    setReproduciendo(estado?.reproduciendo ?? false)
    progreso.actualizar(estado ? reproductor : null)
    if (!estado) {
      setCaratula("")
      return
    }
    setTitulo(estado.titulo)
    setArtista(estado.artista)
    setCaratula(estado.caratula)
    setNombreApp(reproductor.identity || reproductor.bus_name.split(".").pop() || "Player")
    app.actualizar(reproductor)
  }

  function cambiarReproductor(paso: -1 | 1) {
    if (total.get() <= 1) return
    carrusel.deslizar(paso, () => {
      const cantidad = total.get()
      if (cantidad <= 1) return
      setIndice((indice.get() + paso + cantidad) % cantidad)
      actualizar()
    })
  }

  const anterior = () => cambiarReproductor(-1)
  const siguiente = () => cambiarReproductor(1)

  function saltarPista(direccion: "previous" | "next") {
    const p = reproductorActual()
    if (p) void cambiarPista(p.bus_name, direccion).catch(() => {})
  }

  let soltarDispositivo: (() => void) | null = null
  function sincronizarDispositivo() {
    if (quickSettingsVisible.get()) {
      soltarDispositivo ??= pedirDispositivo()
      actualizarDispositivo()
    } else {
      soltarDispositivo?.()
      soltarDispositivo = null
    }
  }

  const cancelarRevision = revisionMultimedia.subscribe(actualizar)
  const cancelarDispositivo = cambiosDispositivo.subscribe(actualizarDispositivo)
  const cancelarVisibilidad = quickSettingsVisible.subscribe(sincronizarDispositivo)
  actualizar()
  sincronizarDispositivo()
  onCleanup(() => {
    cancelarRevision()
    cancelarDispositivo()
    cancelarVisibilidad()
    soltarDispositivo?.()
  })

  const contenido = (
    <box
      orientation={Gtk.Orientation.VERTICAL}
      spacing={4}
      hexpand
      heightRequest={ALTO_TARJETA}
      cssClasses={["qs-media-content"]}
      $={carrusel.fijarContenido}
    >
      {/* Origen a la izquierda, paginador en el centro de la fila y dispositivo a la derecha. */}
      <centerbox cssClasses={["qs-media-switcher-row"]}>
        <box $type="start" spacing={4} halign={Gtk.Align.START}>
          {app.icono}
          <label
            cssClasses={["qs-media-source"]}
            label={nombreApp}
            xalign={0}
            ellipsize={3}
            maxWidthChars={MAX_CARACTERES_APP}
          />
        </box>
        <box
          $type="center"
          spacing={6}
          valign={Gtk.Align.CENTER}
          visible={total((n) => n > 1)}
        >
          <button cssClasses={["qs-media-btn"]} valign={Gtk.Align.CENTER} onClicked={anterior}>
            <label label="󰅁" />
          </button>
          {/* Un círculo por reproductor; el relleno marca el activo. */}
          <label
            cssClasses={["qs-media-count"]}
            label={createComputed([indice, total], (i, n) =>
              Array.from({ length: n }, (_, k) => (k === i ? "●" : "○")).join(" "))}
            halign={Gtk.Align.CENTER}
          />
          <button cssClasses={["qs-media-btn"]} valign={Gtk.Align.CENTER} onClicked={siguiente}>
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
            maxWidthChars={MAX_CARACTERES_DISPOSITIVO}
          />
        </box>
      </centerbox>

      <box spacing={10} vexpand valign={Gtk.Align.CENTER} cssClasses={["qs-media-meta"]}>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={2} hexpand valign={Gtk.Align.CENTER}>
          <label
            cssClasses={["qs-media-title"]}
            label={titulo}
            hexpand
            halign={Gtk.Align.FILL}
            xalign={0}
            ellipsize={3}
            maxWidthChars={MAX_CARACTERES_METADATOS}
          />
          <label
            cssClasses={["qs-media-artist"]}
            label={artista}
            hexpand
            halign={Gtk.Align.FILL}
            xalign={0}
            ellipsize={3}
            maxWidthChars={MAX_CARACTERES_METADATOS}
          />
        </box>
      </box>
      <box orientation={Gtk.Orientation.VERTICAL} spacing={0} cssClasses={["qs-media-footer"]}>
        <box visible={progreso.disponible}>
          {barraProgreso}
        </box>
        {/* El centro queda reservado para los tres controles de reproducción. */}
        <centerbox valign={Gtk.Align.CENTER}>
          {/* El margen de los tiempos invade la pista. Sin canTarget, el gesto llega a la barra. */}
          <box $type="start" hexpand valign={Gtk.Align.CENTER}>
            <label
              cssClasses={["qs-media-time"]}
              label={progreso.posicion}
              canTarget={false}
              halign={Gtk.Align.START}
              hexpand
              marginEnd={10}
              ellipsize={3}
              maxWidthChars={MAX_CARACTERES_TIEMPO}
            />
            <button
              cssClasses={["qs-media-btn", "qs-media-like"]}
              visible={meGusta.visible}
              halign={Gtk.Align.END}
              marginEnd={2}
              onClicked={meGusta.alternar}
            >
              <label label={meGusta.marcado((v) => v ? "󰋑" : "󰋕")} />
            </button>
          </box>
          <box
            $type="center"
            spacing={2}
            halign={Gtk.Align.CENTER}
            valign={Gtk.Align.CENTER}
            cssClasses={["qs-media-controls"]}
          >
            <button cssClasses={["qs-media-btn"]} onClicked={() => saltarPista("previous")}>
              <label label="󰒮" />
            </button>
            <button cssClasses={["qs-media-btn"]} onClicked={() => alternarReproduccion(reproductorActual())}>
              <label label={reproduciendo((v) => v ? "󰏤" : "󰐊")} />
            </button>
            <button cssClasses={["qs-media-btn"]} onClicked={() => saltarPista("next")}>
              <label label="󰒭" />
            </button>
          </box>
          <label
            $type="end"
            cssClasses={["qs-media-time"]}
            label={progreso.duracion}
            canTarget={false}
            halign={Gtk.Align.END}
            valign={Gtk.Align.CENTER}
            marginStart={10}
            ellipsize={3}
            maxWidthChars={MAX_CARACTERES_TIEMPO}
          />
        </centerbox>
      </box>
    </box>
  )

  return (
    <box cssClasses={["qs-media"]} visible={total((n) => n > 0)} overflow={Gtk.Overflow.HIDDEN}>
      <Gtk.GestureClick
        button={Gdk.BUTTON_SECONDARY}
        onReleased={() => enfocarVentanaReproductor(reproductorActual(), closeAllPanels)}
      />
      <Gtk.EventControllerScroll
        flags={Gtk.EventControllerScrollFlags.VERTICAL | Gtk.EventControllerScrollFlags.DISCRETE}
        onScroll={(_self, _dx, dy) => {
          if (total.get() <= 1 || dy === 0) return false
          cambiarReproductor(dy > 0 ? 1 : -1)
          return true
        }}
      />
      <Gtk.Overlay $={(self) => {
        self.set_child(fondo)
        self.add_overlay(contenido)
        self.set_measure_overlay(contenido, true)
      }} />
    </box>
  )
}
