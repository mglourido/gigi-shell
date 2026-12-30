import { For, type Accessor } from "ags"
import { Gtk } from "ags/gtk4"
import TextoInformativo from "./TextoInformativo"
import TituloSubseccion from "./TituloSubseccion"
import ListaAjustes from "./ListaAjustes"
import EntradaTextoAjustes from "./EntradaTextoAjustes"
import BotonAjustes from "./BotonAjustes"

export interface TextosListaClases {
  titulo: string
  ayuda: string
  vacia: string
  placeholder: string
  anadir: string
  quitar: string
  ventana: string
  anadirVentana: string
}

type PropiedadesListaClasesVentana = {
  clases: Accessor<string[]>
  alAnadir: (clase: string) => void
  alQuitar: (clase: string) => void
  textos: TextosListaClases
  visible?: boolean | Accessor<boolean>
  leerClaseActual: () => string | null
}

/** Fila de una clase configurada: el texto + botón de borrar. */
function FilaClase({ clase, alQuitar, quitar }: { clase: string; alQuitar: (c: string) => void; quitar: string }) {
  return (
    <box spacing={5} valign={Gtk.Align.CENTER} cssClasses={["sp-rule-row"]}>
      <label cssClasses={["sp-clase-nombre"]} label={clase} halign={Gtk.Align.START} ellipsize={3} />
      <box hexpand />
      <button
        cssClasses={["sp-rule-del"]}
        onClicked={() => alQuitar(clase)}
        valign={Gtk.Align.CENTER}
        tooltipText={quitar}
      >
        <label label="󰅖" />
      </button>
    </box>
  )
}

export default function ListaClasesVentana({
  clases,
  alAnadir,
  alQuitar,
  textos,
  visible = true,
  leerClaseActual,
}: PropiedadesListaClasesVentana) {
  let entrada: Gtk.Entry

  const anadirEscrito = () => {
    if (!entrada) return
    const valor = entrada.get_text().trim()
    if (!valor) return
    alAnadir(valor)
    entrada.set_text("")
  }

  const anadirActual = () => {
    const clase = (leerClaseActual() ?? "").trim()
    if (clase) alAnadir(clase)
  }

  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={6} cssClasses={["sp-clases"]} visible={visible}>
      <TituloSubseccion label={textos.titulo} halign={Gtk.Align.START} />
      <TextoInformativo label={textos.ayuda} halign={Gtk.Align.START} wrap maxWidthChars={62} xalign={0} />

      <ListaAjustes cantidad={clases((lista: string[]) => lista.length)} vacia={textos.vacia}>
        <For each={clases}>
          {(clase: string) => <FilaClase clase={clase} alQuitar={alQuitar} quitar={textos.quitar} />}
        </For>
      </ListaAjustes>

      <box spacing={6} valign={Gtk.Align.CENTER}>
        <EntradaTextoAjustes
          expandir
          xalign={0}
          placeholderText={textos.placeholder}
          $={(self: Gtk.Entry) => { entrada = self }}
          onActivate={anadirEscrito}
        />
        <BotonAjustes onClicked={anadirEscrito}>
          <label label={textos.anadir} />
        </BotonAjustes>
        <BotonAjustes
          onClicked={anadirActual}
          valign={Gtk.Align.CENTER}
          tooltipText={textos.anadirVentana}
        >
          <label label={`󰊓 ${textos.ventana}`} />
        </BotonAjustes>
      </box>
    </box>
  )
}
