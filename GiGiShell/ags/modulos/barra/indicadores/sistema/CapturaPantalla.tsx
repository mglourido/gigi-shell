import { Gtk } from "ags/gtk4"
import { datosCapturaPantalla } from "../../../../servicios/pantalla/captura"
import { tooltipCaptura } from "../../../../servicios/pantalla/capturaDatos"
import { registrarIndicadorCapsula } from "../../componentes/indicadorCapsula"
import { tituloBarra } from "../../componentes/tituloBarra"
import { pulsar } from "../../componentes/pulso"

export default function CapturaPantalla() {
  return (
    <box
      visible={datosCapturaPantalla((datos) => datos.active)}
      valign={Gtk.Align.CENTER}
      $={(self: Gtk.Widget) => {
        registrarIndicadorCapsula(self)
        tituloBarra(self, datosCapturaPantalla(tooltipCaptura))
      }}
    >
      {/* El pulso vive en el ICONO, no en la pastilla: en la pastilla haría
          parpadear también su fondo, que es justo lo que tiene que quedarse quieto. */}
      <box
        cssClasses={["bar-pill", "sc-pill"]}
        halign={Gtk.Align.CENTER}
        valign={Gtk.Align.CENTER}
      >
        <label
          cssClasses={["recording", "screencast-indicator"]}
          label="󰑊"
          $={(self: Gtk.Widget) => pulsar(self, "captura")}
        />
      </box>
    </box>
  )
}
