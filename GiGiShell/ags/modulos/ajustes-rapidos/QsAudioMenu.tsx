import { Gtk, Gdk } from "ags/gtk4"
import { createState, createBinding, For, createComputed, onCleanup } from "ags"
import { audioDispositivosOcultos, alternarDispositivoAudioOculto } from "../ajustes/preferences"
import { porcentajeMic, crudoDesdePorcentajeMic } from "../../servicios/multimedia/volumenMicrofono"
import { VOLUMEN_MAX, ajustarVolumen } from "../../servicios/multimedia/volumenAmplificado"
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
import { claveDispositivo } from "../../servicios/multimedia/presetsDispositivos"
import { fijarPuntoDulce, puntosDulces } from "../../servicios/multimedia/puntosDulces"
import { pedirConfirmacion } from "../confirmacion/Confirmacion"
import { presentacionApp } from "../../servicios/multimedia/presentacionApps"
import { claveEndpoint, repartirEndpoints } from "../../servicios/multimedia/endpointsAudio"
import AstalWp from "gi://AstalWp"
import { closeAllPanels } from "../../estado/shell"
import { InlineEditableValue } from "../../componentes/InlineEditableValue"
import TextoAcotadoQs from "./componentes/TextoAcotadoQs"
import QsRowLabel from "./componentes/QsRowLabel"
import conMarcaEnPista from "./componentes/conMarcaEnPista"
import ListaDesplazableQs from "./componentes/ListaDesplazableQs"
import { etiquetarEndpointAudio, infoEndpoint, seleccionarDispositivoAudio } from "../../servicios/multimedia/cambioSalida"
import QsMenuHeader from "./componentes/QsMenuHeader"
import { clamp, makeScale } from "./componentes/escala"

function filasMezcla(streams: AstalWp.Stream[]) {
  return streams.map(stream => ({ clave: `s${stream.id}`, props: propsDeStream(stream), stream }))
}

type FilaApp = ReturnType<typeof filasMezcla>[number]

export default function QsAudioMenu({ kind, onBack }: { kind: TipoMezcla; onBack: () => void }) {
  const isSpk = kind === "speaker"
  const audio = AstalWp.get_default()?.audio
  if (!audio) return <box />
  const [audioMode, setAudioMode] = createState<"devices" | "apps">("devices")
  const streams = createBinding(audio, isSpk ? "streams" : "recorders")(filasMezcla)

  function deviceIcon(vol: number, mute: boolean) {
    if (isSpk) {
      if (mute || vol === 0) return "󰝟"
      if (vol < 0.33) return "󰕿"
      if (vol < 0.66) return "󰖀"
      return "󰕾"
    }
    return mute ? "󰍭" : "󰍬"
  }

  const todosLosEndpoints = createBinding(audio, isSpk ? "speakers" : "microphones")
  const listaViva = () => (isSpk ? audio.get_speakers() : audio.get_microphones())

  // El clic adelanta un único id activo. Las señales is-default de cada endpoint
  // lo reconcilian con WirePlumber incluso cuando no llega notify::default-speaker.
  const idPorDefectoReal = (): number | null => {
    const marcado = listaViva().find((e) => e.isDefault)
    if (marcado) return marcado.id
    return (isSpk ? audio.defaultSpeaker?.id : audio.defaultMicrophone?.id) ?? null
  }
  const [idActivo, setIdActivo] = createState<number | null>(idPorDefectoReal())
  const revisarDefault = () => {
    const id = idPorDefectoReal()
    if (id !== null) setIdActivo(id)
  }

  // Hay que reenganchar `notify::is-default` cada vez que cambia la lista: los
  // endpoints se destruyen y se recrean (perfil de tarjeta, USB reenumerado, el
  // nodo HDMI al reconfigurar monitores) y los handlers se irían con ellos.
  const desconectores: Array<() => void> = []
  const soltarHandlers = () => { while (desconectores.length) desconectores.pop()!() }
  const engancharDefaults = () => {
    soltarHandlers()
    for (const ep of listaViva()) {
      const h = ep.connect("notify::is-default", revisarDefault)
      desconectores.push(() => { try { ep.disconnect(h) } catch { } })
    }
    revisarDefault()
  }
  engancharDefaults()
  onCleanup(todosLosEndpoints.subscribe(engancharDefaults))
  const handlerDefaultAudio = audio.connect(
    isSpk ? "notify::default-speaker" : "notify::default-microphone", revisarDefault)
  onCleanup(() => {
    soltarHandlers()
    try { audio.disconnect(handlerDefaultAudio) } catch { }
  })

  // ── Reparto en "se ve" / "está apartado" ───────────────────────────────────
  // Fuera lo que el hardware da por muerto (no vuelve por ningún lado) y aparte
  // lo que el usuario ha escondido con el clic derecho. Preserva las referencias
  // de los endpoints, así que los `<For>` de abajo —que indexan por identidad—
  // no reconstruyen filas al recalcularse.
  const tipoClave = isSpk ? "spk" : "mic"
  const reparto = createComputed(() =>
    repartirEndpoints(todosLosEndpoints(), infoEndpoint, {
      kind: tipoClave,
      ocultos: audioDispositivosOcultos(),
      idActivo: idActivo(),
    }))
  const endpoints = reparto((r) => r.visibles)
  const endpointsOcultos = reparto((r) => r.ocultos)
  const hayOcultos = reparto((r) => r.ocultos.length > 0)
  // Plegado por defecto y **por sesión**: es una lista de descarte, no algo que
  // se venga a consultar. Se repliega sola al quedarse vacía, para no dejar una
  // cabecera "Ocultos (0)" desplegada sobre nada.
  const [ocultosAbiertos, setOcultosAbiertos] = createState(false)
  onCleanup(hayOcultos.subscribe(() => { if (!hayOcultos.get()) setOcultosAbiertos(false) }))

  // ⚠️ El dispositivo EN USO no se puede apartar, y no es una restricción
  // cosmética: `repartirEndpoints` lo mantiene visible mientras sea el activo,
  // así que marcarlo no se nota **en ese momento** — pero deja una trampa
  // armada. El caso real: apartas los cascos USB sin querer, luego los
  // desenchufas, el default se va al HDMI y los cascos ya no aparecen en la
  // lista justo cuando los vuelves a enchufar para elegirlos. Se rechaza en el
  // origen en vez de aceptar un clic que no hace nada visible hoy y muerde
  // dentro de una semana.
  const alternarOculto = (ep: AstalWp.Endpoint) => {
    if (idActivo.get() === ep.id) return
    alternarDispositivoAudioOculto(claveEndpoint(tipoClave, infoEndpoint(ep)))
  }

  return (
    <box cssClasses={[isSpk ? "qs-audio-menu" : "qs-mic-menu"]} orientation={Gtk.Orientation.VERTICAL} spacing={8}>
      <QsMenuHeader title={isSpk ? "Volumen" : "Micrófono"} onBack={onBack}>
        <button
          cssClasses={["qs-icon-btn"]}
          onClicked={() => {
            setAudioMode(audioMode.get() === "devices" ? "apps" : "devices")
          }}
        ><label label={audioMode((m) => m === "devices" ? "󰓃" : "󰋎")} /></button>
      </QsMenuHeader>

      <ListaDesplazableQs>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={8}>
          <box orientation={Gtk.Orientation.VERTICAL} spacing={4} visible={audioMode((m) => m === "devices")}>
            <label cssClasses={["qs-dropdown-header"]} label={isSpk ? "DISPOSITIVOS DE SALIDA" : "DISPOSITIVOS DE ENTRADA"} halign={Gtk.Align.START} />
            <box orientation={Gtk.Orientation.VERTICAL} spacing={4}>
              {/* Con `id`: `reparto` se recomputa cada vez que cambia el
                  dispositivo ACTIVO o la lista de ocultos, y sin él eso reconstruía
                  todas las filas —tirando y rehaciendo cuatro deslizadores por un
                  clic—. El id de AstalWp es el id global de PipeWire: un nodo
                  recreado trae uno nuevo, así que la fila sí se rehace cuando debe. */}
              <For each={endpoints} id={(ep: AstalWp.Endpoint) => ep.id}>
                {(ep: AstalWp.Endpoint) => {
                  const vol = createBinding(ep, "volume")
                  const mute = createBinding(ep, "mute")
                  // Una sola fuente: `idActivo` (ver el bloque de arriba). No se
                  // vuelve a mirar `isDefault` aquí — mezclarlo con el optimista
                  // es lo que pintaba dos filas activas a la vez.
                  const activeClasses = idActivo((id) =>
                    id === ep.id ? ["qs-audio-item", "active"] : ["qs-audio-item"])

                  // Dos líneas: aparato y perfil. Con una sola, y esa una siendo el
                  // perfil, dos filas distintas se leían igual ("Estéreo analógico"
                  // para los cascos USB y para la entrada de la placa) y ninguna
                  // decía de qué aparato hablaba. La segunda se omite si no aporta.
                  const etiqueta = etiquetarEndpointAudio(ep)

                  // La CLAVE del preset sale de `presetsDispositivos.ts`, la MISMA que
                  // usa el vigilante que lo aplica y lo mantiene al día — mismo criterio
                  // que la de las apps, y por el mismo motivo: dos implementaciones que
                  // divergen dejan la fila guardando bajo una clave que nadie lee.
                  const devKey = claveDispositivo(isSpk ? "speaker" : "mic", ep)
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
                      heightRequest: 4, max: maxVol, marcarAmplificado: true,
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

                  const activate = () => {
                    setIdActivo(ep.id)
                    return seleccionarDispositivoAudio(ep, kind)
                  }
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
                        onPressed={() => alternarOculto(ep)}
                      />
                      <box spacing={5}>
                        <box hexpand>
                          <Gtk.GestureClick
                            button={Gdk.BUTTON_PRIMARY}
                            onPressed={activate}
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
                          <label cssClasses={["qs-audio-icon"]} label={createComputed(() => deviceIcon(vol(), mute()))} />
                        </button>
                        <box spacing={5} valign={Gtk.Align.CENTER} hexpand>
                          {/* Sin `valign`: ocupa el alto de la fila, para que un clic derecho
                              que falle la pista de 4 px por poco no oculte el aparato. */}
                          <box hexpand>
                            <Gtk.GestureClick
                              button={Gdk.BUTTON_PRIMARY}
                              onPressed={activate}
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
                }}
              </For>
            </box>

            {/* Cajón de descarte: plegado, debajo de todo y solo si hay algo que
                devolver. Es la otra mitad del clic derecho — sin él, apartar un
                dispositivo sería un viaje de ida y habría que ir a editar el JSON
                a mano para recuperarlo. */}
            <box orientation={Gtk.Orientation.VERTICAL} spacing={4} visible={hayOcultos}>
              <button
                cssClasses={["qs-audio-ocultos-cab"]}
                onClicked={() => setOcultosAbiertos(!ocultosAbiertos.get())}
              >
                <box spacing={6}>
                  <label cssClasses={["qs-audio-ocultos-flecha"]} label={ocultosAbiertos((a) => a ? "󰅀" : "󰅂")} />
                  <label
                    cssClasses={["qs-dropdown-header"]}
                    label={endpointsOcultos((l) => `OCULTOS (${l.length})`)}
                    halign={Gtk.Align.START}
                    hexpand
                  />
                </box>
              </button>
              <box orientation={Gtk.Orientation.VERTICAL} spacing={3} visible={ocultosAbiertos}>
                <For each={endpointsOcultos} id={(ep: AstalWp.Endpoint) => ep.id}>
                  {(ep: AstalWp.Endpoint) => {
                    // Fila compacta a propósito: sin slider ni mute. Un dispositivo
                    // apartado no se maneja desde aquí, solo se devuelve a la lista.
                    const etiqueta = etiquetarEndpointAudio(ep)
                    const restaurar = () => alternarOculto(ep)
                    return (
                      <box cssClasses={["qs-audio-oculto"]} spacing={6}>
                        {/* Los dos botones, por simetría con la tarjeta: el clic
                            derecho es el mismo flip-flop, y el ojo lo hace
                            descubrible para quien no sepa que existe. */}
                        <Gtk.GestureClick button={Gdk.BUTTON_SECONDARY} onPressed={restaurar} />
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
                          onClicked={restaurar}
                          valign={Gtk.Align.CENTER}
                        ><label cssClasses={["qs-audio-icon"]} label="󰈈" /></button>
                      </box>
                    )
                  }}
                </For>
              </box>
            </box>
          </box>

          <box orientation={Gtk.Orientation.VERTICAL} spacing={4} visible={audioMode((m) => m === "apps")}>
            <label cssClasses={["qs-dropdown-header"]} label={isSpk ? "MEZCLA DE APLICACIONES" : "MEZCLA DE ENTRADAS"} halign={Gtk.Align.START} />
            <box orientation={Gtk.Orientation.VERTICAL} spacing={3}>
              <For each={streams} id={(f: FilaApp) => f.clave}>
                {(fila: FilaApp) => {
                  const props = fila.props
                  const stream = fila.stream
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
                      heightRequest: 4, max: VOLUMEN_MAX, marcarAmplificado: true,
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
                            label={createComputed(() => deviceIcon(currentVol(), silenciado()))}
                          />
                        </button>
                        {conMarcaEnPista(streamScale, 0.5)}
                      </box>
                    </box>
                  )
                }}
              </For>
            </box>
          </box>
        </box>
      </ListaDesplazableQs>
    </box>
  )
}
