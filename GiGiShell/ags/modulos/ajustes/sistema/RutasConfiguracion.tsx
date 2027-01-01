// Rutas de configuración por servicio: las mismas que pregunta el instalador. Solo se guardan;
// colocar los ficheros y configurar el servicio queda en manos del usuario.
import { createState } from "ags"
import { Gtk } from "ags/gtk4"
import { BotonAjustes, EntradaTextoAjustes, TarjetaAjustes, TextoInformativo, TituloAjuste } from "../componentes"
import { estadoRuta, guardarRuta, rutaGuardada } from "../../../servicios/sistema/rutasServicios"
import { SERVICIOS_RUTA, normalizarRuta, type ServicioRuta } from "../../../servicios/sistema/rutasServiciosDatos"
import { formatearTexto } from "../../../textos/formatear"
import textos from "../../../textos/ajustes/rutas.json" with { type: "json" }

// Los que AGS no lee: la ruta solo la usa `install.sh`.
const SOLO_INSTALADOR: readonly ServicioRuta[] = ["kde", "mime", "udev", "modulos", "logind"]

type Aviso = { texto: string; clases: string[] }

const BIEN = ["account-notice", "ok"]
const MAL = ["account-notice", "error"]

function avisoDe(servicio: ServicioRuta): Aviso {
  const { estado, fichero } = estadoRuta(servicio)
  if (estado === "encontrado") return { texto: formatearTexto(textos.encontrado, { fichero }), clases: BIEN }
  // Que el fichero no esté todavía no es un error: el rojo queda para lo que no se guarda.
  return { texto: estado === "ausente" ? textos.ausente : textos.sinComprobar, clases: ["sp-field-hint"] }
}

function FilaRuta({ servicio }: { servicio: ServicioRuta }) {
  const { titulo, uso } = textos.servicios[servicio]
  const [aviso, setAviso] = createState<Aviso>(avisoDe(servicio))
  let entrada: Gtk.Entry
  const guardar = () => {
    const texto = entrada.get_text()
    if (normalizarRuta(texto) === null) return setAviso({ texto: textos.noAbsoluta, clases: MAL })
    if (!guardarRuta(servicio, texto)) return setAviso({ texto: textos.noGuardada, clases: MAL })
    const guardada = rutaGuardada(servicio)
    entrada.set_text(guardada)
    const { texto: estado, clases } = avisoDe(servicio)
    setAviso({ texto: formatearTexto(guardada ? textos.guardada : textos.sinRuta, { estado }), clases })
  }
  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={5} cssClasses={["dev-row"]}>
      <TituloAjuste label={titulo} halign={Gtk.Align.START} />
      <TextoInformativo label={SOLO_INSTALADOR.includes(servicio) ? `${uso}. ${textos.alActualizar}` : uso}
        halign={Gtk.Align.START} wrap maxWidthChars={62} xalign={0} />
      <box spacing={6} valign={Gtk.Align.CENTER}>
        <EntradaTextoAjustes
          expandir
          xalign={0}
          text={rutaGuardada(servicio)}
          placeholderText={textos.detectar}
          $={(self: Gtk.Entry) => { entrada = self }}
          onActivate={guardar}
        />
        <BotonAjustes label={textos.guardar} onClicked={guardar} />
      </box>
      <label cssClasses={aviso((a) => a.clases)} label={aviso((a) => a.texto)}
        halign={Gtk.Align.START} wrap maxWidthChars={62} xalign={0} />
    </box>
  )
}

export default function RutasConfiguracion() {
  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={14}>
      <TextoInformativo label={textos.descripcion} halign={Gtk.Align.START} wrap maxWidthChars={62} xalign={0} />
      <TarjetaAjustes titulo={textos.tarjeta} icono="󰉋">
        {SERVICIOS_RUTA.map((servicio) => <FilaRuta servicio={servicio} />)}
      </TarjetaAjustes>
    </box>
  )
}
