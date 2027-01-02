import { Gtk } from "ags/gtk4"
import { createState, createBinding, For, createComputed, onCleanup } from "ags"
import type AstalWp from "gi://AstalWp"
import { obtenerAudioWirePlumber } from "../../servicios/multimedia/wireplumber"
import { audioDispositivosOcultos, alternarDispositivoAudioOculto } from "../ajustes/preferences"
import { type TipoMezcla } from "../../servicios/multimedia/presetsApps"
import { claveEndpoint, repartirEndpoints } from "../../servicios/multimedia/endpointsAudio"
import ListaDesplazableQs from "./componentes/ListaDesplazableQs"
import { infoEndpoint, seleccionarDispositivoAudio } from "../../servicios/multimedia/cambioSalida"
import {
  leerPredeterminadoAudio,
  observarPredeterminadoAudio,
} from "../../servicios/multimedia/predeterminadoAudio"
import QsMenuHeader from "./componentes/QsMenuHeader"
import { QsAudioDeviceRow, QsAudioHiddenRow } from "./QsAudioDeviceRow"
import { QsAudioStreamRow } from "./QsAudioStreamRow"

function filasMezcla(streams: AstalWp.Stream[]) {
  return streams.map(stream => ({ clave: `s${stream.id}`, stream }))
}

type FilaApp = ReturnType<typeof filasMezcla>[number]

export default function QsAudioMenu({ kind, onBack }: { kind: TipoMezcla; onBack: () => void }) {
  const isSpk = kind === "speaker"
  const audio = obtenerAudioWirePlumber()
  if (!audio) return <box />
  const [audioMode, setAudioMode] = createState<"devices" | "apps">("devices")
  const streams = createBinding(audio, isSpk ? "streams" : "recorders")(filasMezcla)

  const todosLosEndpoints = createBinding(audio, isSpk ? "speakers" : "microphones")
  // El clic adelanta la selección y el servicio vuelve a sincronizarla con PipeWire.
  const [idActivo, setIdActivo] = createState<number | null>(leerPredeterminadoAudio(audio, kind)?.id ?? null)
  onCleanup(observarPredeterminadoAudio(audio, kind, ep => setIdActivo(ep?.id ?? null)))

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
                {(ep: AstalWp.Endpoint) => (
                  <QsAudioDeviceRow
                    endpoint={ep}
                    kind={kind}
                    // Una sola fuente: `idActivo`. No se vuelve a mirar
                    // `isDefault`: mezclarlo con el optimista pintaba dos filas activas a la vez.
                    activeClasses={idActivo((id) =>
                      id === ep.id ? ["qs-audio-item", "active"] : ["qs-audio-item"])}
                    onActivate={() => {
                      setIdActivo(ep.id)
                      void seleccionarDispositivoAudio(ep, kind)
                    }}
                    onHide={() => alternarOculto(ep)}
                  />
                )}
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
                  {(ep: AstalWp.Endpoint) => (
                    <QsAudioHiddenRow endpoint={ep} onRestore={() => alternarOculto(ep)} />
                  )}
                </For>
              </box>
            </box>
          </box>

          <box orientation={Gtk.Orientation.VERTICAL} spacing={4} visible={audioMode((m) => m === "apps")}>
            <label cssClasses={["qs-dropdown-header"]} label={isSpk ? "MEZCLA DE APLICACIONES" : "MEZCLA DE ENTRADAS"} halign={Gtk.Align.START} />
            <box orientation={Gtk.Orientation.VERTICAL} spacing={3}>
              <For each={streams} id={(f: FilaApp) => f.clave}>
                {(fila: FilaApp) => <QsAudioStreamRow stream={fila.stream} kind={kind} />}
              </For>
            </box>
          </box>
        </box>
      </ListaDesplazableQs>
    </box>
  )
}
