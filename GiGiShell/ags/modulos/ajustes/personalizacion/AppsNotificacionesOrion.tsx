// La lista usa el nombre con el que se anuncia la app en sus notificaciones.
import { For, createComputed } from "ags"
import { Gtk } from "ags/gtk4"
import FilaTextoEliminable from "../componentes/FilaTextoEliminable"
import TextoInformativo from "../componentes/TextoInformativo"
import TituloSubseccion from "../componentes/TituloSubseccion"
import { ListaAjustes, EntradaTextoAjustes, BotonAjustes } from "../componentes"
import { orionNotisApps, addOrionNotisApp, removeOrionNotisApp, orionEnabled } from "../preferences"
import { notifications } from "../../notificaciones/store"
import textos from "../../../textos/ajustes/personalizacion.json" with { type: "json" }

const t = textos.orion.notificaciones

export default function AppsNotificacionesOrion() {
  let entrada: Gtk.Entry
  const anadirEscrito = () => {
    const valor = entrada?.get_text().trim()
    if (!valor) return
    addOrionNotisApp(valor)
    entrada.set_text("")
  }

  // Apps que han notificado y que la lista todavía no cubre. Los avisos del
  // sistema no cuentan: la página de Orion tampoco los enseña nunca.
  const sugerencias = createComputed(() => {
    const lista = orionNotisApps()
    const vistas = new Set<string>()
    for (const n of notifications()) {
      if (n.source === "system" || !n.appName) continue
      const nombre = n.appName.trim()
      const bajo = nombre.toLowerCase()
      if (lista.some((a) => bajo.includes(a))) continue
      vistas.add(nombre)
    }
    return [...vistas].sort((a, b) => a.localeCompare(b)).slice(0, 4)
  })

  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={6} cssClasses={["sp-clases"]} visible={orionEnabled}>
      <TituloSubseccion label={t.titulo} halign={Gtk.Align.START} />
      <TextoInformativo label={t.ayuda} halign={Gtk.Align.START} wrap maxWidthChars={62} xalign={0} />

      <ListaAjustes
        cantidad={orionNotisApps((lista: string[]) => lista.length)}
        alto={orionNotisApps((lista: string[]) => Math.max(40, Math.min(180, lista.length * 36)))}
        vacia={t.vacia}
        cssClasses={["orion-notis-lista"]}
      >
        <For each={orionNotisApps}>
          {(app: string) => <FilaTextoEliminable texto={app} alQuitar={() => removeOrionNotisApp(app)} quitar={t.quitar} />}
        </For>
      </ListaAjustes>

      <box spacing={6} valign={Gtk.Align.CENTER}>
        <EntradaTextoAjustes
          expandir
          xalign={0}
          placeholderText={t.placeholder}
          $={(self: Gtk.Entry) => { entrada = self }}
          onActivate={anadirEscrito}
        />
        <BotonAjustes onClicked={anadirEscrito}>
          <label label={t.anadir} />
        </BotonAjustes>
      </box>

      <box orientation={Gtk.Orientation.VERTICAL} spacing={4} visible={sugerencias((l) => l.length > 0)}>
        <TextoInformativo label={t.sugerencias} halign={Gtk.Align.START} />
        <Gtk.FlowBox
          cssClasses={["orion-notis-sugerencias"]}
          selectionMode={Gtk.SelectionMode.NONE}
          minChildrenPerLine={1}
          maxChildrenPerLine={4}
          rowSpacing={4}
          columnSpacing={4}
          homogeneous={false}
          halign={Gtk.Align.START}
        >
          <For each={sugerencias}>
            {(app: string) => (
              <button
                cssClasses={["sp-add-rule", "orion-notis-sugerencia"]}
                halign={Gtk.Align.START}
                valign={Gtk.Align.CENTER}
                onClicked={() => addOrionNotisApp(app)}
                tooltipText={`${t.anadir} ${app}`}
              >
                <label label={`+ ${app}`} />
              </button>
            )}
          </For>
        </Gtk.FlowBox>
      </box>
    </box>
  )
}
