import { Accessor, createComputed } from "ags"
import { Gtk } from "ags/gtk4"
import {
  mantenerDespiertoActivo,
  mantenerPantallaActiva,
  pedirSegundosMantenerDespierto,
  tiempoRestanteMantenerDespierto,
} from "../../../servicios/energia/mantenerDespierto"
import { textoTooltipMantenerDespierto } from "../../../servicios/energia/tiempoMantenerDespierto"
import { tituloBarra } from "../componentes/tituloBarra"

export default function IndicadorMantenerDespierto() {
  const texto = createComputed(
    [tiempoRestanteMantenerDespierto, mantenerPantallaActiva],
    (restante: number | null, pantallaActiva: boolean) =>
      textoTooltipMantenerDespierto(restante, pantallaActiva),
  )
  // El título enseña segundos, y `tituloBarra` solo se suscribe mientras está abierto: esa
  // suscripción es justo «hay alguien mirando», así que pide el tick de 1 s mientras dura.
  // Primero la suscripción y luego la demanda, que publica al instante y corrige el texto
  // que el título leyó al abrirse (con nadie mirando, puede llevar hasta un minuto de atraso).
  const tooltip = new Accessor(() => texto.get(), (alCambiar) => {
    const soltarTexto = texto.subscribe(alCambiar)
    const soltarSegundos = pedirSegundosMantenerDespierto()
    return () => {
      soltarSegundos()
      soltarTexto()
    }
  })

  return (
    <box
      visible={mantenerDespiertoActivo}
      valign={Gtk.Align.CENTER}
      cssClasses={["wakeup-indicator"]}
      $={(self: Gtk.Widget) => tituloBarra(self, tooltip)}
    >
      <label cssClasses={["wakeup-icon"]} label="󰅶" />
    </box>
  )
}
