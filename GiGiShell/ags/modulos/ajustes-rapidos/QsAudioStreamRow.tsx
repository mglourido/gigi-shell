import { Gtk, Gdk } from "ags/gtk4"
import { createState, createBinding, createComputed, onCleanup } from "ags"
import type AstalWp from "gi://AstalWp"
import {
  audioPresets,
  setAudioPresets,
  guardarAudioPresets,
  clavePreset,
  nombreDeProps,
  propsDeStream,
  type TipoMezcla,
} from "../../servicios/multimedia/presetsApps"
import { fijarVolumenEndpoint } from "../../servicios/multimedia/escrituraVolumen"
import { presentacionApp } from "../../servicios/multimedia/presentacionApps"
import { iconoMezcla } from "../../servicios/multimedia/iconoMezcla"
import { InlineEditableValue } from "../../componentes/InlineEditableValue"
import QsRowLabel from "./componentes/QsRowLabel"
import conMarcaEnPista from "../../componentes/conMarcaEnPista"
import { PASO_VOLUMEN, VOLUMEN_MAX, ajustarVolumen } from "../../servicios/multimedia/volumenAmplificado"
import { makeScale } from "./componentes/escala"

export function QsAudioStreamRow({ stream, kind }: { stream: AstalWp.Stream; kind: TipoMezcla }) {
  const isSpk = kind === "speaker"
  const props = propsDeStream(stream)
  const nombreCrudo = nombreDeProps(props)
  const key = clavePreset(kind, nombreCrudo)
  const { nombre, icono, gicono, glifo } = presentacionApp(props, kind)
  const iconoFila = glifo
    ? <label cssClasses={["qs-stream-icon", "qs-stream-glifo"]} label={glifo} />
    : gicono
      ? <Gtk.Image gicon={gicono} cssClasses={["qs-stream-icon"]} />
      : <Gtk.Image iconName={icono} cssClasses={["qs-stream-icon"]} />

  const [currentVol, setCurrentVol] = createState(stream.volume)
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
  const isMedia = isSpk && (nombreCrudo.toLowerCase().includes("spotify") || props["media.name"])
  const streamScale = makeScale(
    isMedia ? ["qs-slider", "media"] : ["qs-slider", isSpk ? "app" : "mic"],
    () => currentVol.get(),
    (v) => {
      setCurrentVol(v)
      const p = { ...audioPresets.get(), [key]: v }
      setAudioPresets(p)
      guardarAudioPresets(p)
      applyVol(v)
    },
    (cb) => avisarCambio.push(cb),
    {
      heightRequest: 4, max: VOLUMEN_MAX, marcarAmplificado: true, paso: PASO_VOLUMEN,
      ajustar: (v) => ajustarVolumen(v),
    },
  )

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
      <Gtk.GestureClick button={Gdk.BUTTON_SECONDARY} onPressed={alternarSilencio} />
      <box spacing={6} valign={Gtk.Align.CENTER}>
        <QsRowLabel
          icon={iconoFila}
          title={nombre}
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
          <label cssClasses={["qs-audio-icon"]} label={createComputed(() => iconoMezcla(currentVol(), silenciado(), kind))} />
        </button>
        {conMarcaEnPista(streamScale, 0.5)}
      </box>
    </box>
  )
}
