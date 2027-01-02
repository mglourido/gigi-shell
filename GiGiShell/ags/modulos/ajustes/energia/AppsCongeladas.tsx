// modulos/ajustes/energia/AppsCongeladas.tsx — el allowlist de apps que congela la
// suspensión falsa (Ajustes > Energía).
//
// La lista explícita y el riesgo de congelar procesos con red se explican en
// `docs/suspension-falsa.md`, § «Congelar apps». Los nombres se guardan; los scopes
// que llevan PID se resuelven al congelar.
// Se cargan candidatos al abrir la tarjeta y a petición, no con cada tecla.
// El Gtk.Entry queda fuera de las listas reconstruidas para preservar el foco.

import { For, createState } from "ags"
import { Gtk } from "ags/gtk4"
import FilaTextoEliminable from "../componentes/FilaTextoEliminable"
import { BotonAjustes, EntradaTextoAjustes, ListaAjustes, TarjetaAjustes, TextoInformativo, TituloSubseccion } from "../componentes"
import { esAppProhibida } from "../../../servicios/energia/suspensionFalsa/scopesApps"
import { leerAppsConScope } from "../../../servicios/energia/suspensionFalsa/scopesSystemd"
import { sfAppsCongeladas, setSfAppsCongeladas } from "../../../servicios/energia/powerState.ts"
import textos from "../../../textos/ajustes/energia.json" with { type: "json" }
import { formatearTexto } from "../../../textos/formatear"

export default function AppsCongeladas() {
  const [candidatos, fijarCandidatos] = createState<string[]>([])
  // Mensaje de rechazo. Es un estado y no un `print`: si añadir un nombre no hace nada y
  // no dice por qué, el usuario repite el gesto convencido de que la UI está rota.
  const [rechazo, fijarRechazo] = createState("")
  let entrada: Gtk.Entry

  const refrescar = () => {
    void leerAppsConScope().then(fijarCandidatos)
  }
  refrescar()

  const anadir = (bruto: string) => {
    const nombre = bruto.trim()
    if (!nombre) return
    if (esAppProhibida(nombre)) {
      fijarRechazo(formatearTexto(textos.suspensionFalsa.apps.prohibida, { nombre }))
      return
    }
    fijarRechazo("")
    const lista = sfAppsCongeladas.get()
    if (lista.includes(nombre)) return
    setSfAppsCongeladas([...lista, nombre])
  }

  const anadirEscrito = () => {
    if (!entrada) return
    anadir(entrada.get_text())
    // Se limpia siempre, también tras un rechazo: el mensaje ya explica lo ocurrido y
    // dejar el texto invita a pulsar otra vez esperando otro resultado.
    entrada.set_text("")
  }

  return (
    <TarjetaAjustes titulo={textos.grupos.suspensionFalsaApps} icono="󰉼">
      <box orientation={Gtk.Orientation.VERTICAL} spacing={6} cssClasses={["dev-row"]} hexpand>
        <TextoInformativo label={textos.suspensionFalsa.apps.descripcion} maxWidthChars={62} />
        <TextoInformativo
          label={textos.suspensionFalsa.apps.aviso}
          cssClasses={["sp-field-hint-warn"]}
          maxWidthChars={62}
        />
      </box>

      <box orientation={Gtk.Orientation.VERTICAL} spacing={6} cssClasses={["dev-row"]} hexpand>
        <TituloSubseccion label={textos.suspensionFalsa.apps.titulo} />
        <TextoInformativo label={textos.suspensionFalsa.apps.ayuda} maxWidthChars={62} />

        <ListaAjustes cantidad={sfAppsCongeladas((lista: string[]) => lista.length)} vacia={textos.suspensionFalsa.apps.vacia}>
          {/* Indexado por el propio nombre: la lista es de cadenas y el nombre es único
              (el setter deduplica), así que es la clave natural y quitar una entrada no
              reconstruye las demás. */}
          <For each={sfAppsCongeladas} id={(nombre: string) => nombre}>
            {(nombre: string) => <FilaTextoEliminable texto={nombre} quitar={textos.suspensionFalsa.apps.quitar}
              alQuitar={() => setSfAppsCongeladas(sfAppsCongeladas.get().filter((a) => a !== nombre))} />}
          </For>
        </ListaAjustes>

        <box spacing={6} valign={Gtk.Align.CENTER}>
          <EntradaTextoAjustes
            expandir
            xalign={0}
            placeholderText={textos.suspensionFalsa.apps.placeholder}
            $={(self: Gtk.Entry) => { entrada = self }}
            onActivate={anadirEscrito}
          />
          <button cssClasses={["sp-add-rule"]} onClicked={anadirEscrito} valign={Gtk.Align.CENTER}>
            <label label={textos.suspensionFalsa.apps.anadir} />
          </button>
        </box>

        <TextoInformativo
          label={rechazo}
          cssClasses={["sp-field-hint-warn"]}
          visible={rechazo((m: string) => m !== "")}
          maxWidthChars={62}
        />
      </box>

      <box orientation={Gtk.Orientation.VERTICAL} spacing={6} cssClasses={["dev-row"]} hexpand>
        <box spacing={8} valign={Gtk.Align.CENTER}>
          <TituloSubseccion label={textos.suspensionFalsa.apps.candidatos} hexpand />
          <BotonAjustes tooltipText={textos.suspensionFalsa.apps.actualizar} onClicked={refrescar}>
            <label label="󰑐" />
          </BotonAjustes>
        </box>
        <TextoInformativo label={textos.suspensionFalsa.apps.candidatosAyuda} maxWidthChars={62} />

        <ListaAjustes cantidad={candidatos((lista) => lista.length)} vacia={textos.suspensionFalsa.apps.sinCandidatos}>
          <For each={candidatos} id={(nombre: string) => nombre}>
            {(nombre: string) => (
              <box spacing={5} valign={Gtk.Align.CENTER} cssClasses={["sp-rule-row"]}>
                <label cssClasses={["sp-clase-nombre"]} label={nombre} halign={Gtk.Align.START} ellipsize={3} />
                <box hexpand />
                {/* El botón se apaga cuando la app ya está guardada Y cuando es una de las
                    que nunca deben congelarse: enseñarla igual (sale en la lista de
                    scopes) pero sin poder añadirla es más honesto que esconderla y dejar
                    que el usuario la escriba a mano en el campo de arriba. */}
                <BotonAjustes
                  tooltipText={sfAppsCongeladas((lista: string[]) =>
                    esAppProhibida(nombre)
                      ? formatearTexto(textos.suspensionFalsa.apps.prohibida, { nombre })
                      : lista.includes(nombre)
                        ? textos.suspensionFalsa.apps.yaEsta
                        : textos.suspensionFalsa.apps.anadir)}
                  sensitive={sfAppsCongeladas((lista: string[]) =>
                    !lista.includes(nombre) && !esAppProhibida(nombre))}
                  onClicked={() => anadir(nombre)}
                >
                  <label label="󰐕" />
                </BotonAjustes>
              </box>
            )}
          </For>
        </ListaAjustes>
      </box>
    </TarjetaAjustes>
  )
}
