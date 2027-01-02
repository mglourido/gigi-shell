import { Gtk } from "ags/gtk4"
import { createComputed, createState, onCleanup } from "ags"
import { micOsdVisible, setMicOsdVisible } from "../../estado/shell"
import { micOsdEnabled } from "../ajustes/preferences"
import { fraccionMostradaMic, porcentajeMic } from "../../servicios/multimedia/volumenMicrofono"
import { leerEstadoAudioPredeterminado, observarEstadoAudioPredeterminado, type EstadoAudioPredeterminado } from "../../servicios/multimedia/estadoAudioPredeterminado"
import { puntosDulces } from "../../servicios/multimedia/puntosDulces"
import conMarcaEnPista from "../../componentes/conMarcaEnPista"

let micOsdTimeout: number | null = null
let micOsdReady = false
setTimeout(() => { micOsdReady = true }, 3000)

function hideMicOSD() {
    setMicOsdVisible(false)
    if (micOsdTimeout) clearTimeout(micOsdTimeout)
    micOsdTimeout = null
}

/** `startup`: resumen del arranque, que solo sale si el micrófono está abierto. */
export function showMicOSD(startup = false) {
    // Algunos dispositivos publican un cambio de mute al inicializar PipeWire.
    // No tiene valor mostrarlo durante el arranque de la sesión.
    if ((!startup && !micOsdReady) || !micOsdEnabled.get()) {
        hideMicOSD()
        return
    }
    if (startup) {
        const microfono = leerEstadoAudioPredeterminado("mic")
        if (!microfono || microfono.silenciado || microfono.volumen <= 0) {
            hideMicOSD()
            return
        }
    }
    setMicOsdVisible(true)
    if (micOsdTimeout) {
        clearTimeout(micOsdTimeout)
    }
    micOsdTimeout = setTimeout(() => {
        setMicOsdVisible(false)
        micOsdTimeout = null
    }, 2000)
}

micOsdEnabled.subscribe(() => {
    if (!micOsdEnabled.get()) hideMicOSD()
})

function getMicOsdIcon(v: number, muted: boolean) {
    if (muted || v === 0) return "󰍭" // Muted mic icon
    return "󰍬" // Unmuted mic icon
}

export function TarjetaMicrofonoOSD({
    onSetup,
}: {
    onSetup?: (self: Gtk.Box) => void
} = {}) {
    const [microfono, setMicrofono] = createState<EstadoAudioPredeterminado | null>(null)
    onCleanup(observarEstadoAudioPredeterminado("mic", setMicrofono))

    const icon = microfono((e) => getMicOsdIcon(e?.volumen ?? 0, e?.silenciado ?? true))
    const vol = microfono((e) => fraccionMostradaMic(e?.volumen ?? 0))
    const percent = microfono((e) => e ? `${porcentajeMic(e.volumen)}` : "—")
    const muted = microfono((e) => !e || e.silenciado || e.volumen === 0)
    const marcaDulce = createComputed(() => {
        const clave = microfono()?.clave
        const marca = clave ? puntosDulces()[clave] : undefined
        return marca === undefined ? null : fraccionMostradaMic(marca)
    })

    return (
        <box
            visible={micOsdVisible}
            cssClasses={muted((isMuted) => [
                "osd-container",
                "osd-microphone",
                isMuted ? "osd-muted" : "osd-active",
            ])}
            orientation={Gtk.Orientation.HORIZONTAL}
            halign={Gtk.Align.CENTER}
            valign={Gtk.Align.START}
            overflow={Gtk.Overflow.HIDDEN}
            spacing={15}
            $={(self: Gtk.Box) => { onSetup?.(self) }}
        >
            <label cssClasses={["osd-icon"]} label={icon} />
            <box cssClasses={["osd-progress-container"]} valign={Gtk.Align.CENTER} hexpand>
                {conMarcaEnPista(
                    <Gtk.ProgressBar
                        cssClasses={["osd-progress"]}
                        fraction={vol}
                        valign={Gtk.Align.CENTER}
                        hexpand
                    /> as Gtk.ProgressBar,
                    marcaDulce, { tirador: 0, clase: "punto-dulce" },
                )}
            </box>
            <label cssClasses={["osd-percentage"]} label={percent} />
        </box>
    )
}
