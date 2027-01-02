import { Gtk, Gdk } from "ags/gtk4"
import { createBinding, createComputed, onCleanup } from "ags"
import type AstalWp from "gi://AstalWp"
import {
  audioPresets,
  setAudioPresets,
  guardarAudioPresets,
  type TipoMezcla,
} from "../../servicios/multimedia/presetsApps"
import { claveDispositivo } from "../../servicios/multimedia/presetsDispositivos"
import { porcentajeMic, crudoDesdePorcentajeMic } from "../../servicios/multimedia/volumenMicrofono"
import { PASO_VOLUMEN, VOLUMEN_MAX, ajustarVolumen } from "../../servicios/multimedia/volumenAmplificado"
import { fijarVolumenEndpoint } from "../../servicios/multimedia/escrituraVolumen"
import { fijarPuntoDulce, puntosDulces } from "../../servicios/multimedia/puntosDulces"
import { etiquetarEndpointAudio, seleccionarDispositivoAudio } from "../../servicios/multimedia/cambioSalida"
import { iconoMezcla } from "../../servicios/multimedia/iconoMezcla"
import { pedirConfirmacion } from "../confirmacion/Confirmacion"
import { closeAllPanels } from "../../estado/shell"
import { InlineEditableValue } from "../../componentes/InlineEditableValue"
import TextoAcotadoQs from "./componentes/TextoAcotadoQs"
import conMarcaEnPista from "../../componentes/conMarcaEnPista"
import { clamp, makeScale } from "./componentes/escala"

export function QsAudioDeviceRow({
  endpoint,
  kind,
  activeClasses,
  onActivate,
  onHide,
}: {
  endpoint: AstalWp.Endpoint
  kind: TipoMezcla
  activeClasses: any
  onActivate: () => void
  onHide: () => void
}) {
  const ep = endpoint
  const isSpk = kind === "speaker"
  const vol = createBinding(ep, "volume")
  const mute = createBinding(ep, "mute")
  const etiqueta = etiquetarEndpointAudio(ep)
  const devKey = claveDispositivo(kind, ep)
  const maxVol = isSpk ? VOLUMEN_MAX : crudoDesdePorcentajeMic(VOLUMEN_MAX * 100)
  const aPorcentaje = (v: number) => isSpk ? Math.round(v * 100) : porcentajeMic(v)
  const desdePorcentaje = (p: number) =>
    isSpk ? clamp(p / 100, 0, VOLUMEN_MAX) : crudoDesdePorcentajeMic(p)

  const cambiarVolumen = (v: number) => {
    fijarVolumenEndpoint(ep, v)
    const p = { ...audioPresets.get(), [devKey]: v }
    setAudioPresets(p)
    guardarAudioPresets(p)
  }

  const scale = makeScale(
    ["qs-slider", isSpk ? "speaker" : "mic"],
    () => ep.volume,
    cambiarVolumen,
    (cb) => {
      const manejador = ep.connect("notify::volume", cb)
      onCleanup(() => { try { ep.disconnect(manejador) } catch { } })
    },
    {
      heightRequest: 4, max: maxVol, marcarAmplificado: true, paso: PASO_VOLUMEN,
      ajustar: (v) => ajustarVolumen(v, maxVol),
    },
  )

  const pintarSilencio = () => {
    if (ep.mute) scale.add_css_class("silenciado")
    else scale.remove_css_class("silenciado")
  }
  pintarSilencio()
  const manejadorMute = ep.connect("notify::mute", pintarSilencio)
  onCleanup(() => { try { ep.disconnect(manejadorMute) } catch { } })

  const marcaDulce = puntosDulces((p) => {
    const v = p[devKey]
    return v === undefined ? null : v / maxVol
  })
  const pedirPuntoDulce = async () => {
    const nuevo = ep.volume
    const anterior = puntosDulces.get()[devKey]
    closeAllPanels()
    const si = await pedirConfirmacion({
      icono: isSpk ? "󰕾" : "󰍬",
      titulo: `¿Marcar ${aPorcentaje(nuevo)} % como punto dulce?`,
      detalle: anterior === undefined
        ? etiqueta.titulo
        : `${etiqueta.titulo}\nSustituye a la marca actual (${aPorcentaje(anterior)} %).`,
      aceptar: "Marcar",
    })
    if (si) fijarPuntoDulce(devKey, nuevo)
  }
  const irAlPuntoDulce = () => {
    const marca = puntosDulces.get()[devKey]
    if (marca !== undefined) cambiarVolumen(clamp(marca, 0, maxVol))
  }

  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={5} cssClasses={activeClasses}>
      <Gtk.GestureClick button={Gdk.BUTTON_SECONDARY} onPressed={onHide} />
      <box spacing={5}>
        <box hexpand>
          <Gtk.GestureClick button={Gdk.BUTTON_PRIMARY} onPressed={onActivate} />
          <box orientation={Gtk.Orientation.VERTICAL} hexpand>
            <TextoAcotadoQs cssClasses={["qs-audio-name"]} label={etiqueta.titulo} />
            <TextoAcotadoQs
              cssClasses={["qs-audio-sub"]}
              label={etiqueta.subtitulo}
              visible={etiqueta.subtitulo !== ""}
            />
          </box>
        </box>
        <button
          cssClasses={["qs-audio-dulce-btn"]}
          valign={Gtk.Align.END}
          visible={marcaDulce((m) => m !== null)}
          onClicked={irAlPuntoDulce}
        ><label label="󰓾" /></button>
      </box>
      <box spacing={5} valign={Gtk.Align.CENTER}>
        <button cssClasses={["qs-audio-card-btn"]} onClicked={() => { ep.mute = !ep.mute }}>
          <label cssClasses={["qs-audio-icon"]} label={createComputed(() => iconoMezcla(vol(), mute(), kind))} />
        </button>
        <box spacing={5} valign={Gtk.Align.CENTER} hexpand>
          <box hexpand>
            <Gtk.GestureClick button={Gdk.BUTTON_PRIMARY} onPressed={onActivate} />
            <Gtk.GestureClick
              button={Gdk.BUTTON_SECONDARY}
              propagationPhase={Gtk.PropagationPhase.CAPTURE}
              onPressed={(gesto) => {
                gesto.set_state(Gtk.EventSequenceState.CLAIMED)
                void pedirPuntoDulce()
              }}
            />
            {conMarcaEnPista(conMarcaEnPista(scale, 0.5), marcaDulce, { clase: "punto-dulce" })}
          </box>
          <InlineEditableValue
            display={vol((v) => `${aPorcentaje(v)}`)}
            getValue={() => aPorcentaje(ep.volume)}
            onCommit={(value) => cambiarVolumen(desdePorcentaje(value))}
            min={0} max={VOLUMEN_MAX * 100}
            labelClass="qs-audio-vol-pct"
            tooltip=""
            widthRequest={28}
            centrado
          />
        </box>
      </box>
    </box>
  )
}

export function QsAudioHiddenRow({ endpoint, onRestore }: { endpoint: AstalWp.Endpoint; onRestore: () => void }) {
  const etiqueta = etiquetarEndpointAudio(endpoint)
  return (
    <box cssClasses={["qs-audio-oculto"]} spacing={6}>
      <Gtk.GestureClick button={Gdk.BUTTON_SECONDARY} onPressed={onRestore} />
      <box orientation={Gtk.Orientation.VERTICAL} hexpand>
        <TextoAcotadoQs cssClasses={["qs-audio-name"]} label={etiqueta.titulo} />
        <TextoAcotadoQs
          cssClasses={["qs-audio-sub"]}
          label={etiqueta.subtitulo}
          visible={etiqueta.subtitulo !== ""}
        />
      </box>
      <button cssClasses={["qs-audio-card-btn"]} onClicked={onRestore} valign={Gtk.Align.CENTER}>
        <label cssClasses={["qs-audio-icon"]} label="󰈈" />
      </button>
    </box>
  )
}
