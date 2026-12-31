import { createComputed } from "ags"
import { Gdk, Gtk } from "ags/gtk4"
import { estadoSpotify } from "../../../../servicios/multimedia/mpris"
import { alternarReproduccion } from "../../../../servicios/multimedia/controlReproductor"
import { enfocarVentanaReproductor } from "../../../../servicios/multimedia/ventanaReproductor"
import CaratulaCompacta from "./CaratulaCompacta"
import { crearAuraCaratulaSpotify } from "./AuraCaratulaSpotify"
import OndaSpotify from "./OndaSpotify"
import type { EstadoVisibilidadBarra } from "../../../../estado/visibilidadBarra"
import { colorBarrasSpotify, portadaSpotifyEnabled } from "../../../ajustes/preferences"

/** Reproductor mínimo de Spotify para el centro de la barra. */
export default function ReproduccionSpotify({ visibilidad }: { visibilidad: EstadoVisibilidadBarra }) {
  const reproductorActual = () => estadoSpotify.get()?.reproductor ?? null

  const visible = estadoSpotify((estado) => Boolean(estado && (
    estado.esAnuncio || estado.reproductor.title || estado.reproductor.artist
  )))
  const titulo = estadoSpotify((estado) => estado?.titulo ?? "")
  const artista = estadoSpotify((estado) => estado?.artista ?? "")
  const caratula = estadoSpotify((estado) => estado?.caratula ?? "")
  const aura = crearAuraCaratulaSpotify(visibilidad, portadaSpotifyEnabled, caratula)

  // La pastilla es un Overlay para apilar el aura DEBAJO del contenido: asoma por
  // detrás de la portada, que va pegada al borde izquierdo (sin relleno);
  // `overflow` recorta el aura a las esquinas.
  return (
    <Gtk.Overlay
      visible={visible}
      // `con-portada` / `sin-portada` permiten un diseño distinto para cada caso.
      cssClasses={createComputed([colorBarrasSpotify, portadaSpotifyEnabled], (color, portada) => [
        "bar-spotify",
        portada ? "con-portada" : "sin-portada",
        ...(color === "rgb" ? ["rgb"] : []),
      ])}
      overflow={Gtk.Overflow.HIDDEN}
      valign={Gtk.Align.CENTER}
      $={(overlay: Gtk.Overlay) => {
        // El aura es el hijo base (queda por debajo); el contenido va encima y es el
        // que da el tamaño a la pastilla, de ahí `set_measure_overlay`.
        overlay.set_child(aura.widget)
        const contenido = (
          <box spacing={3}>
            <box spacing={7}>
              <box visible={portadaSpotifyEnabled}>
                <CaratulaCompacta ruta={caratula} />
              </box>
              <box
                orientation={Gtk.Orientation.VERTICAL}
                valign={Gtk.Align.CENTER}
                widthRequest={145}
              >
                <label
                  cssClasses={["bar-spotify-title"]}
                  label={titulo}
                  halign={Gtk.Align.START}
                  ellipsize={3}
                  maxWidthChars={24}
                />
                <label
                  cssClasses={["bar-spotify-artist"]}
                  label={artista}
                  halign={Gtk.Align.START}
                  ellipsize={3}
                  maxWidthChars={24}
                />
              </box>
            </box>
            <OndaSpotify visibilidad={visibilidad} alAnimar={aura.animar} />
            <Gtk.GestureClick
              button={1}
              onReleased={() => alternarReproduccion(reproductorActual())}
            />
            <Gtk.GestureClick button={Gdk.BUTTON_SECONDARY} onReleased={() => enfocarVentanaReproductor(reproductorActual())} />
          </box>
        ) as Gtk.Widget
        overlay.add_overlay(contenido)
        overlay.set_measure_overlay(contenido, true)
      }}
    />
  )
}
