import { Gtk, Gdk } from "ags/gtk4"
import { pulsar } from "../../componentes/pulso"
import { crearEstadoIndicadorMicrofono } from "../../../../servicios/multimedia/estadoIndicadorMicrofono"
import { microfonoAppsIgnoradas } from "../../../ajustes/preferences"

export default function Microfono() {
    const { visible, silenciado, alternarSilencio } = crearEstadoIndicadorMicrofono(microfonoAppsIgnoradas)

    return (
        <box
            visible={visible}
            valign={Gtk.Align.CENTER}
            $={(self: Gtk.Widget) => pulsar(self, "captura", silenciado((m) => !m))}
            cssClasses={silenciado((m) =>
                m ? ["recording", "mic-indicator", "muted"] : ["recording", "mic-indicator"],
            )}
        >
            <Gtk.GestureClick
                button={Gdk.BUTTON_SECONDARY}
                onPressed={(self) => {
                    alternarSilencio()
                    self.set_state(Gtk.EventSequenceState.CLAIMED)
                }}
            />
            <label
                cssClasses={["icon"]}
                label={silenciado((m) => (m ? "󰍭" : "󰍬"))}
            />
        </box>
    )
}
