import { Gtk, Gdk } from "ags/gtk4"
import { createBinding, createComputed, onCleanup, type Accessor } from "ags"
import type AstalWp from "gi://AstalWp"
import { porcentajeMic, crudoDesdePorcentajeMic } from "../../servicios/multimedia/volumenMicrofono"
import { PASO_VOLUMEN, VOLUMEN_MAX, ajustarVolumen } from "../../servicios/multimedia/volumenAmplificado"
import { fijarVolumenEndpoint } from "../../servicios/multimedia/escrituraVolumen"
import {
  audioPresets,
  setAudioPresets,
  guardarAudioPresets,
  type TipoMezcla,
} from "../../servicios/multimedia/presetsApps"
import { claveDispositivo } from "../../servicios/multimedia/presetsDispositivos"
import { fijarPuntoDulce, puntosDulces } from "../../servicios/multimedia/puntosDulces"
import { pedirConfirmacion } from "../confirmacion/Confirmacion"
import { closeAllPanels } from "../../estado/shell"
import { InlineEditableValue } from "../../componentes/InlineEditableValue"
import TextoAcotadoQs from "./componentes/TextoAcotadoQs"
import conMarcaEnPista from "../../componentes/conMarcaEnPista"
import { etiquetarEndpointAudio } from "../../servicios/multimedia/cambioSalida"
import { clamp, makeScale } from "./componentes/escala"
import { iconoMezcla } from "../../servicios/multimedia/iconoMezcla"

/** Un aparato de la lista: nombre, deslizador, mute y punto dulce. */
export function QsAudioDeviceRow({
  endpoint: ep,
  kind,
  activeClasses,
  onActivate,
  onHide,
}: {
  endpoint: AstalWp.Endpoint
  kind: TipoMezcla
  activeClasses: Accessor<string[]>
  onActivate: () => void
  onHide: () => void
}) {
  const isSpk = kind === "speaker"
  const vol = createBinding(ep, "volume")
  const mute = createBinding(ep, "mute")
  // Dos líneas: aparato y perfil. Con una sola, y esa una siendo el
  // perfil, dos filas distintas se leían igual ("Estéreo analógico"
  // para los cascos USB y para la entrada de la placa) y ninguna
  // decía de qué aparato hablaba. La segunda se omite si no aporta.
  const etiqueta = etiquetarEndpointAudio(ep)

  // La CLAVE del preset sale de `presetsDispositivos.ts`, la MISMA que
  // usa el vigilante que lo aplica y lo mantiene al día — mismo criterio
  // que la de las apps, y por el mismo motivo: dos implementaciones que
  // divergen dejan la fila guardando bajo una clave que nadie lee.
  const devKey = claveDispositivo(kind, ep)
  // El micro tiene su propia escala: el 100 % de la UI es
  // `MIC_SAFE_MAX` de la curva cruda de PipeWire
  // (`servicios/multimedia/volumenMicrofono.ts`; hoy 1.00, o sea el
  // máximo real). `aPorcentaje`/`desdePorcentaje`
  // son la MISMA conversión que usan la pastilla y el OSD: tenerla en
  // un solo sitio es lo que impide que dos vistas del mismo micro
  // enseñen números distintos, que es justo lo que pasaba.
  // El tope es el 200 %: por encima del 100 % es amplificación por
  // software, igual que el 153 % de pavucontrol pero sin su límite
  // de +11 dB (ver `volumenAmplificado.ts`). Para el micro el tope
  // se expresa en su propia escala, no en fracción cruda.
  const maxVol = isSpk ? VOLUMEN_MAX : crudoDesdePorcentajeMic(VOLUMEN_MAX * 100)
  const aPorcentaje = (v: number) => isSpk ? Math.round(v * 100) : porcentajeMic(v)
  const desdePorcentaje = (p: number) =>
    isSpk ? clamp(p / 100, 0, VOLUMEN_MAX) : crudoDesdePorcentajeMic(p)
  // presetsDispositivos.ts restaura y sigue el volumen desde el alta del endpoint.
  // Lo comparten la barra, la casilla del número y el botón del punto dulce.
  const cambiarVolumen = (v: number) => {
    // `fijarVolumenEndpoint`, NO `ep.volume = v`: el setter de
    // AstalWp recorta a 1.5 en silencio (ver el módulo).
    fijarVolumenEndpoint(ep, v)
    const p = { ...audioPresets.get(), [devKey]: v }
    setAudioPresets(p)
    guardarAudioPresets(p)
  }

  const scale = makeScale(
    ["qs-slider", isSpk ? "speaker" : "mic"],
    () => ep.volume,
    cambiarVolumen,
    // Se DESCONECTA al morir la fila. Sin esto cada reconstrucción
    // dejaba un manejador vivo sobre el endpoint, escribiendo en el
    // ajuste de un deslizador ya desechado: no da error, solo va
    // acumulando trabajo por cada clic en un dispositivo.
    (cb) => {
      const manejador = ep.connect("notify::volume", cb)
      onCleanup(() => { try { ep.disconnect(manejador) } catch { } })
    },
    {
      heightRequest: 4, max: maxVol, marcarAmplificado: true, paso: PASO_VOLUMEN,
      ajustar: (v) => ajustarVolumen(v, maxVol),
    },
  )

  // Barra en azul oscuro mientras el aparato está silenciado. Se recalcula desde
  // el mute del endpoint (también si lo cambia otra herramienta) y se desconecta
  // al morir la fila, igual que el volumen.
  const pintarSilencio = () => {
    if (ep.mute) scale.add_css_class("silenciado")
    else scale.remove_css_class("silenciado")
  }
  pintarSilencio()
  const manejadorMute = ep.connect("notify::mute", pintarSilencio)
  onCleanup(() => { try { ep.disconnect(manejadorMute) } catch { } })

  const toggleMute = () => {
    ep.mute = !ep.mute
  }

  // Punto dulce: solo una raya, no toca el volumen. Se marca `ep.volume` tal
  // cual: PipeWire lo conserva aunque el aparato esté silenciado. Se lee al
  // pulsar, no al confirmar, para guardar justo el número que se ha preguntado.
  const marcaDulce = puntosDulces((p) => {
    const v = p[devKey]
    return v === undefined ? null : v / maxVol
  })
  const pedirPuntoDulce = async () => {
    const nuevo = ep.volume
    const anterior = puntosDulces.get()[devKey]
    // La tarjeta se lleva el puntero y el panel se cerraría solo a los 300 ms,
    // a mitad de la pregunta: se cierra ya.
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
  // Lleva el volumen a la marca. No toca el silencio.
  const irAlPuntoDulce = () => {
    const marca = puntosDulces.get()[devKey]
    if (marca !== undefined) cambiarVolumen(clamp(marca, 0, maxVol))
  }

  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={5} cssClasses={activeClasses}>
      {/* Clic derecho = apartar. Va en la tarjeta ENTERA y no en un
          botón porque cualquier botón aquí competiría con el clic
          izquierdo, que ya está tomado por "elegir este dispositivo"
          en el nombre y en el slider. El clic derecho estaba libre en
          toda la tarjeta y no colisiona con el arrastre del slider,
          que es primario. La excepción es la barra: ahí el clic derecho
          marca el punto dulce y no llega hasta aquí. */}
      <Gtk.GestureClick
        button={Gdk.BUTTON_SECONDARY}
        onPressed={onHide}
      />
      <box spacing={5}>
        <box hexpand>
          <Gtk.GestureClick
            button={Gdk.BUTTON_PRIMARY}
            onPressed={onActivate}
          />
          <box orientation={Gtk.Orientation.VERTICAL} hexpand>
            <TextoAcotadoQs cssClasses={["qs-audio-name"]} label={etiqueta.titulo} />
            <TextoAcotadoQs
              cssClasses={["qs-audio-sub"]}
              label={etiqueta.subtitulo}
              visible={etiqueta.subtitulo !== ""}
            />
          </box>
        </box>
        {/* Fuera de la caja del nombre: dentro, su gesto elegiría además este
            aparato (un `Gtk.Button` no reclama el clic hasta soltarlo). */}
        <button
          cssClasses={["qs-audio-dulce-btn"]}
          valign={Gtk.Align.END}
          visible={marcaDulce((m) => m !== null)}
          onClicked={irAlPuntoDulce}
        >
          <label label="󰓾" />
        </button>
      </box>
      <box spacing={5} valign={Gtk.Align.CENTER}>
        <button cssClasses={["qs-audio-card-btn"]} onClicked={toggleMute}>
          <label cssClasses={["qs-audio-icon"]} label={createComputed(() => iconoMezcla(vol(), mute(), kind))} />
        </button>
        <box spacing={5} valign={Gtk.Align.CENTER} hexpand>
          {/* Sin `valign`: ocupa el alto de la fila, para que un clic derecho
              que falle la pista de 4 px por poco no oculte el aparato. */}
          <box hexpand>
            <Gtk.GestureClick
              button={Gdk.BUTTON_PRIMARY}
              onPressed={onActivate}
            />
            {/* En CAPTURE y reclamado: GtkRange usa el clic derecho en la pista
                para mover el valor, y la tarjeta para ocultar el aparato. */}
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

/** Fila compacta de un aparato apartado: solo se devuelve a la lista. */
export function QsAudioHiddenRow({ endpoint: ep, onRestore }: { endpoint: AstalWp.Endpoint; onRestore: () => void }) {
  // Fila compacta a propósito: sin slider ni mute. Un dispositivo
  // apartado no se maneja desde aquí, solo se devuelve a la lista.
  const etiqueta = etiquetarEndpointAudio(ep)
  return (
    <box cssClasses={["qs-audio-oculto"]} spacing={6}>
      {/* Los dos botones, por simetría con la tarjeta: el clic
          derecho es el mismo flip-flop, y el ojo lo hace
          descubrible para quien no sepa que existe. */}
      <Gtk.GestureClick button={Gdk.BUTTON_SECONDARY} onPressed={onRestore} />
      <box orientation={Gtk.Orientation.VERTICAL} hexpand>
        <TextoAcotadoQs cssClasses={["qs-audio-name"]} label={etiqueta.titulo} />
        <TextoAcotadoQs
          cssClasses={["qs-audio-sub"]}
          label={etiqueta.subtitulo}
          visible={etiqueta.subtitulo !== ""}
        />
      </box>
      <button
        cssClasses={["qs-audio-card-btn"]}
        onClicked={onRestore}
        valign={Gtk.Align.CENTER}
      ><label cssClasses={["qs-audio-icon"]} label="󰈈" /></button>
    </box>
  )
}
