// El panel OVERLAY taparía un diálogo normal de archivos. Las carpetas fijas
// se enumeran en la ayuda y las personalizadas se editan por ruta.
import { For, createState } from "ags"
import { Gtk } from "ags/gtk4"
import FilaTextoEliminable from "../componentes/FilaTextoEliminable"
import GLib from "gi://GLib"
import TextoInformativo from "../componentes/TextoInformativo"
import TituloSubseccion from "../componentes/TituloSubseccion"
import { ListaAjustes, EntradaTextoAjustes, BotonAjustes } from "../componentes"
import {
  orionRutasEjecutables, addOrionRutaEjecutables, removeOrionRutaEjecutables, orionEnabled,
} from "../preferences"
import { expandirCarpeta } from "../../orion/data/ejecutables.modelo"
import textos from "../../../textos/ajustes/personalizacion.json" with { type: "json" }

const t = textos.orion.ejecutables

export default function CarpetasEjecutablesOrion() {
  let entrada: Gtk.Entry
  const [aviso, setAviso] = createState("")

  const anadirEscrita = () => {
    const valor = entrada?.get_text().trim()
    if (!valor) return
    if (!addOrionRutaEjecutables(valor)) {
      setAviso(t.invalida)
      return
    }
    const existe = GLib.file_test(expandirCarpeta(valor, GLib.get_home_dir()), GLib.FileTest.IS_DIR)
    setAviso(existe ? "" : t.noExiste)
    entrada.set_text("")
  }

  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={6} cssClasses={["sp-clases"]} visible={orionEnabled}>
      <TituloSubseccion label={t.titulo} halign={Gtk.Align.START} />
      <TextoInformativo label={t.ayuda} halign={Gtk.Align.START} wrap maxWidthChars={62} xalign={0} />

      <ListaAjustes
        cantidad={orionRutasEjecutables((lista: string[]) => lista.length)}
        alto={orionRutasEjecutables((lista: string[]) => Math.max(40, Math.min(180, lista.length * 36)))}
        vacia={t.vacia}
        cssClasses={["orion-notis-lista"]}
      >
        <For each={orionRutasEjecutables}>
          {(ruta: string) => <FilaTextoEliminable texto={ruta} alQuitar={() => removeOrionRutaEjecutables(ruta)} quitar={t.quitar} ruta />}
        </For>
      </ListaAjustes>

      <box spacing={6} valign={Gtk.Align.CENTER}>
        <EntradaTextoAjustes
          expandir
          xalign={0}
          placeholderText={t.placeholder}
          $={(self: Gtk.Entry) => { entrada = self }}
          onActivate={anadirEscrita}
        />
        <BotonAjustes onClicked={anadirEscrita}>
          <label label={t.anadir} />
        </BotonAjustes>
      </box>
      <TextoInformativo label={aviso} visible={aviso((a) => a.length > 0)} halign={Gtk.Align.START} wrap maxWidthChars={62} xalign={0} />
    </box>
  )
}
