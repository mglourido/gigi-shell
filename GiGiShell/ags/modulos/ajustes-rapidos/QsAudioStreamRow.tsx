import { Gtk, Gdk } from "ags/gtk4"
import { createState, createBinding, createComputed, onCleanup } from "ags"
import type AstalWp from "gi://AstalWp"
import { PASO_VOLUMEN, VOLUMEN_MAX, ajustarVolumen } from "../../servicios/multimedia/volumenAmplificado"
import { fijarVolumenEndpoint } from "../../servicios/multimedia/escrituraVolumen"
import {
  audioPresets,
  setAudioPresets,
  guardarAudioPresets,
  clavePreset,
  nombreDeProps,
  propsDeStream,
  type TipoMezcla,
} from "../../servicios/multimedia/presetsApps"
import { presentacionApp } from "../../servicios/multimedia/presentacionApps"
import { InlineEditableValue } from "../../componentes/InlineEditableValue"
import QsRowLabel from "./componentes/QsRowLabel"
import conMarcaEnPista from "../../componentes/conMarcaEnPista"
import { makeScale } from "./componentes/escala"
import { iconoMezcla } from "../../servicios/multimedia/iconoMezcla"

/** Volumen y silencio de una app (su stream) en el mezclador. */
export function QsAudioStreamRow({ stream, kind }: { stream: AstalWp.Stream; kind: TipoMezcla }) {
  const isSpk = kind === "speaker"
  const props = propsDeStream(stream)
  // La CLAVE del preset sale de `presetsApps.ts`, la MISMA que usa el
  // vigilante para aplicar. Estaba duplicada a mano aquí y ya costó un
  // fallo silencioso (la fila de mic guardaba con `mic:` y el poller
  // aplicaba con `app:mic:`, así que el preset no se releía nunca).
  const nombreCrudo = nombreDeProps(props)
  const key = clavePreset(kind, nombreCrudo)
  // Lo que se ENSEÑA es otra cosa: `application.name` lo pone la app y
  // llega como binario en minúscula ("spotify") o con sufijo de rol
  // ("Brave input"). `presentacionApp` lo resuelve —nombre e icono—
  // contra el `.desktop` instalado; ver `identidadApps.ts`. La clave no
  // puede seguirle: cambiarla invalidaría `audioPresets.json` y el
  // vigilante no puede depender de GTK.
  // Un JUEGO no tiene `.desktop`, así que aquí puede llegar un icono de
  // recurso (el PNG de `steam_icon_<appid>`) o, sin ninguno, el glifo de
  // juego de la barra en vez del icono genérico de audio — ver
  // `presentacionApps.ts`. Las tres formas son excluyentes.
  const { nombre: name, icono: icon, gicono, glifo } = presentacionApp(props, kind)
  const iconoFila = glifo
    ? <label cssClasses={["qs-stream-icon", "qs-stream-glifo"]} label={glifo} />
    : gicono
      ? <Gtk.Image gicon={gicono} cssClasses={["qs-stream-icon"]} />
      : <Gtk.Image iconName={icon} cssClasses={["qs-stream-icon"]} />

  const [currentVol, setCurrentVol] = createState(stream.volume)

  // El volumen del stream se ESCUCHA. Antes se re-sembraba reconstruyendo
  // la fila en cada vuelta del sondeo, de ahí que el `<For>` fuera sin
  // `id` a propósito y que hubiera un congelado de 2,5 s tras tocar el
  // deslizador para que la vuelta siguiente no lo pisara. Con la señal no
  // hace falta ninguna de las dos cosas, y un cambio hecho desde fuera
  // (pavucontrol, `wpctl`, la propia app) se ve al momento.
  //
  // La guarda de 300 ms es contra nuestro PROPIO eco: el tramo amplificado
  // se escribe con `wpctl` (ver `escrituraVolumen.ts`), que tarda, y sin
  // ella un valor en vuelo volvería como notificación y daría un tirón al
  // deslizador que el usuario está arrastrando.
  let ultimaEscritura = 0
  const avisarCambio: Array<() => void> = []
  const manejador = stream.connect("notify::volume", () => {
    if (Date.now() - ultimaEscritura < 300) return
    setCurrentVol(stream.volume)
    for (const avisar of avisarCambio) avisar()
  })
  onCleanup(() => { try { stream.disconnect(manejador) } catch { } })

  const applyVol = (v: number) => {
    ultimaEscritura = Date.now()
    fijarVolumenEndpoint(stream, v)
  }
  // El modo "media" (slider ancho tipo Spotify) solo existe para
  // altavoces; las entradas de micrófono siempre usan el slider "mic".
  const isMedia = isSpk && (nombreCrudo.toLowerCase().includes("spotify") || props["media.name"])
  const streamScale = makeScale(
    isMedia ? ["qs-slider", "media"] : ["qs-slider", isSpk ? "app" : "mic"],
    () => currentVol.get(),
    (v) => {
      setCurrentVol(v)
      const p = { ...audioPresets.get() }
      p[key] = v
      setAudioPresets(p)
      guardarAudioPresets(p)
      applyVol(v)
    },
    // Re-lee el valor cuando el volumen lo cambia OTRO (la propia app,
    // pavucontrol): sin esto el deslizador se quedaría donde lo dejó el
    // usuario mientras el número de al lado ya dice otra cosa.
    (cb) => avisarCambio.push(cb),
    // El tope de AstalWp es 1.5 y los presets llegan al 200 %; de ese
    // tramo se encarga `fijarVolumenEndpoint`. Aquí el 200 % solo sube el
    // techo del deslizador (el mismo boost por app que da pavucontrol).
    {
      heightRequest: 4, max: VOLUMEN_MAX, marcarAmplificado: true, paso: PASO_VOLUMEN,
      ajustar: (v) => ajustarVolumen(v),
    },
  )

  // Silenciar la app (su stream): botón a la izquierda de la barra y clic derecho
  // en toda la fila; la barra pasa a azul oscuro mientras está silenciada.
  const silenciado = createBinding(stream, "mute")
  const alternarSilencio = () => { stream.mute = !stream.mute }
  const pintarSilencio = () => {
    if (stream.mute) streamScale.add_css_class("silenciado")
    else streamScale.remove_css_class("silenciado")
  }
  pintarSilencio()
  const manejadorMute = stream.connect("notify::mute", pintarSilencio)
  onCleanup(() => { try { stream.disconnect(manejadorMute) } catch { } })

  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={0} cssClasses={["qs-wifi-item", "qs-audio-app-item"]}>
      <Gtk.GestureClick
        button={Gdk.BUTTON_SECONDARY}
        onPressed={alternarSilencio}
      />
      <box spacing={6} valign={Gtk.Align.CENTER}>
        <QsRowLabel
          icon={iconoFila}
          title={name}
          titleClass="qs-section-label"
          spacing={6}
          cssClasses={["qs-audio-app-nombre"]}
        />
        <InlineEditableValue
          display={currentVol((v) => `${Math.round(v * 100)}`)}
          getValue={() => currentVol.get() * 100}
          onCommit={(value) => {
            const v = value / 100
            setCurrentVol(v)
            const p = { ...audioPresets.get(), [key]: v }
            setAudioPresets(p)
            guardarAudioPresets(p)
            applyVol(v)
          }}
          min={0} max={VOLUMEN_MAX * 100}
          labelClass="qs-section-pct"
          tooltip=""
          widthRequest={24}
          centrado
        />
      </box>
      <box spacing={6} cssClasses={["qs-audio-app-controles"]}>
        <button cssClasses={["qs-audio-card-btn"]} onClicked={alternarSilencio} valign={Gtk.Align.CENTER}>
          <label
            cssClasses={["qs-audio-icon"]}
            label={createComputed(() => iconoMezcla(currentVol(), silenciado(), kind))}
          />
        </button>
        {conMarcaEnPista(streamScale, 0.5)}
      </box>
    </box>
  )
}
