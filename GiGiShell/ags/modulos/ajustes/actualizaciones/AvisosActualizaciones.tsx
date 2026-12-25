// Qué vigila el monitor de fondo (hypr/scripts/updates-monitor.sh) para los iconos de la barra.
import { createComputed, For } from "ags"
import { Gtk } from "ags/gtk4"
import {
  AjusteInterruptor, EntradaTextoAjustes, ListaAjustes, TarjetaAjustes, TextoInformativo, TituloAjuste, TituloSubseccion,
} from "../componentes"
import {
  updatesMonitorEnabled, setUpdatesMonitorEnabled,
  updatesPeriodicEnabled, setUpdatesPeriodicEnabled,
  updatesIntervalHours, setUpdatesIntervalHours,
  updatesWatchList, addUpdatesWatch, removeUpdatesWatch,
} from "../preferences"
import textos from "../../../textos/ajustes/actualizaciones.json" with { type: "json" }

// Paquetes vigilados: nombres exactos; el monitor avisa del primero que encuentre.
function PaquetesVigilados() {
  const t = textos.avisos.vigilados
  let entrada: Gtk.Entry
  const anadir = () => {
    const valor = entrada?.get_text().trim() ?? ""
    if (!valor) return
    addUpdatesWatch(valor)
    entrada.set_text("")
  }
  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={6} cssClasses={["dev-row"]} visible={updatesMonitorEnabled}>
      <TituloSubseccion label={t.titulo} halign={Gtk.Align.START} />
      <TextoInformativo label={t.ayuda} halign={Gtk.Align.START} wrap maxWidthChars={62} xalign={0} />
      <ListaAjustes cantidad={updatesWatchList((lista: string[]) => lista.length)} vacia={t.vacia}>
        <For each={updatesWatchList}>
          {(nombre: string) => (
            <box spacing={5} valign={Gtk.Align.CENTER} cssClasses={["sp-rule-row"]}>
              <label cssClasses={["sp-clase-nombre"]} label={nombre} halign={Gtk.Align.START} ellipsize={3} />
              <box hexpand />
              <button cssClasses={["sp-rule-del"]} onClicked={() => removeUpdatesWatch(nombre)} valign={Gtk.Align.CENTER} tooltipText={t.quitar}>
                <label label="󰅖" />
              </button>
            </box>
          )}
        </For>
      </ListaAjustes>
      <box spacing={6} valign={Gtk.Align.CENTER}>
        <EntradaTextoAjustes
          expandir
          xalign={0}
          placeholderText={t.placeholder}
          $={(self: Gtk.Entry) => { entrada = self }}
          onActivate={anadir}
        />
        <button cssClasses={["sp-add-rule"]} onClicked={anadir} valign={Gtk.Align.CENTER}>
          <label label={t.anadir} />
        </button>
      </box>
    </box>
  )
}

export default function AvisosActualizaciones() {
  const t = textos.avisos
  let entradaHoras: Gtk.Entry
  const mostrarIntervalo = createComputed(() => updatesMonitorEnabled() && updatesPeriodicEnabled())
  const guardarHoras = () => {
    const horas = parseInt((entradaHoras?.get_text() ?? "").trim(), 10)
    if (Number.isFinite(horas) && horas >= 1) setUpdatesIntervalHours(horas)
    entradaHoras.set_text(String(updatesIntervalHours.get()))
  }
  return (
    <TarjetaAjustes titulo={t.tarjeta} icono="󰂚">
      <AjusteInterruptor titulo={t.titulo} informacion={t.descripcion} activo={updatesMonitorEnabled} alAlternar={() => setUpdatesMonitorEnabled(!updatesMonitorEnabled.get())} />
      <AjusteInterruptor titulo={t.periodicas.titulo} informacion={t.periodicas.descripcion} activo={updatesPeriodicEnabled} visible={updatesMonitorEnabled} alAlternar={() => setUpdatesPeriodicEnabled(!updatesPeriodicEnabled.get())} />
      <box orientation={Gtk.Orientation.VERTICAL} spacing={5} cssClasses={["dev-row"]} visible={mostrarIntervalo}>
        <TituloAjuste label={t.intervalo.titulo} halign={Gtk.Align.START} />
        <TextoInformativo label={t.intervalo.descripcion} halign={Gtk.Align.START} wrap maxWidthChars={62} xalign={0} />
        <box spacing={6} valign={Gtk.Align.CENTER}>
          <entry
            cssClasses={["sp-num-input"]}
            hexpand
            placeholderText={t.intervalo.placeholder}
            $={(self: Gtk.Entry) => { entradaHoras = self; self.set_text(String(updatesIntervalHours.get())) }}
            onActivate={guardarHoras}
          />
          <button cssClasses={["sp-add-rule"]} onClicked={guardarHoras} valign={Gtk.Align.CENTER}>
            <label label={t.intervalo.guardar} />
          </button>
        </box>
      </box>
      <PaquetesVigilados />
    </TarjetaAjustes>
  )
}
