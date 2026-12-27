import app from "ags/gtk4/app"
import { Astal, Gtk, Gdk } from "ags/gtk4"
import { createComputed, createState, onCleanup } from "ags"
import { crearCicloVida } from "../../utilidades/cicloVida"
import AstalWp from "gi://AstalWp"
import {
    osdVisible, setOsdVisible, micOsdVisible,
    brightness, brightnessOsdVisible,
} from "../../estado/shell"
import { TarjetaMicrofonoOSD } from "./MicOSD"
import { barAutoHideEnabled, volumeOsdEnabled } from "../ajustes/preferences"
import { clipWindowInputToContent } from "../../utilidades/inputRegion"
import { claveDispositivo } from "../../servicios/multimedia/presetsDispositivos"
import { puntosDulces } from "../../servicios/multimedia/puntosDulces"
import conMarcaEnPista from "../ajustes-rapidos/componentes/conMarcaEnPista"
import { obtenerControlVisibilidadBarra } from "../../estado/visibilidadBarra"

// Debe coincidir con `$radius-ajustes` (estilos/_colores.scss): recorta la región de entrada a la silueta de la tarjeta.
const RADIO_ESQUINAS_OSD = 4
const DURACION_ENTRADA_OSD_MS = 180

let osdTimeout: number | null = null

function hideOSD() {
    setOsdVisible(false)
    if (osdTimeout) clearTimeout(osdTimeout)
    osdTimeout = null
}

export function showOSD(startup = false) {
    if (!volumeOsdEnabled.get()) {
        hideOSD()
        return
    }
    const speaker = AstalWp.get_default()?.audio?.defaultSpeaker
    if (!speaker || (startup && (speaker.mute || speaker.volume <= 0))) {
        hideOSD()
        return
    }
    setOsdVisible(true)
    if (osdTimeout) {
        clearTimeout(osdTimeout)
    }
    osdTimeout = setTimeout(() => {
        setOsdVisible(false)
        osdTimeout = null
    }, 2000)
}

volumeOsdEnabled.subscribe(() => {
    if (!volumeOsdEnabled.get()) hideOSD()
})

function getOsdIcon(v: number, muted: boolean) {
    if (muted || v === 0) return "󰝟"
    if (v < 0.20) return "󰕿"
    if (v < 0.40) return "󰖀"
    if (v < 0.60) return "󰕾"
    return "󰕾"
}

function getBrightnessIcon(v: number) {
    if (v < 0.25) return "󰃞"
    if (v < 0.50) return "󰃝"
    if (v < 0.75) return "󰃟"
    return "󰃠"
}

export default function OSD(gdkmonitor: Gdk.Monitor) {
    const visibilidadBarra = obtenerControlVisibilidadBarra(gdkmonitor)
    const wp = AstalWp.get_default()
    const audio = wp?.audio
    let speaker: AstalWp.Endpoint | null = audio?.defaultSpeaker ?? null

    const anyOsdVisible = createComputed(
        () => osdVisible() || brightnessOsdVisible() || micOsdVisible(),
    )

    const [volumeIcon, setVolumeIcon] = createState(speaker ? getOsdIcon(speaker.volume, speaker.mute) : "󰝟")
    const [volumeLevel, setVolumeLevel] = createState(speaker?.volume ?? 0)
    const [volumePercent, setVolumePercent] = createState(speaker ? `${Math.round(speaker.volume * 100)}` : "—")
    const [volumeAppearance, setVolumeAppearance] = createState<"volume" | "muted">(
        speaker?.mute ? "muted" : "volume",
    )
    // Raya del punto dulce. Depende también de `osdVisible` para releer de qué aparato se trata:
    // `defaultSpeaker` es un objeto fijo que cambia de aparato sin emitir `notify::default-speaker`.
    const marcaDulce = createComputed(() => {
        osdVisible()
        const marcas = puntosDulces()
        return speaker ? marcas[claveDispositivo("speaker", speaker)] ?? null : null
    })
    const brightnessIcon = createComputed(() => getBrightnessIcon(brightness()))
    const brightnessPercent = createComputed(() => `${Math.round(brightness() * 100)}`)
    let tarjetaVolumen: Gtk.Box
    let tarjetaBrillo: Gtk.Box
    let tarjetaMicrofono: Gtk.Box
    let recalcularRegionEntrada: (() => void) | null = null
    let temporizadorRecorte: number | null = null

    const actualizarRegionEntrada = () => {
        recalcularRegionEntrada?.()
        if (temporizadorRecorte !== null) clearTimeout(temporizadorRecorte)
        // La animación usa transform: hay que medir de nuevo cuando vuelve a
        // identidad o la región conservaría el desplazamiento del primer frame.
        temporizadorRecorte = setTimeout(() => {
            recalcularRegionEntrada?.()
            temporizadorRecorte = null
        }, DURACION_ENTRADA_OSD_MS + 20)
    }

    const updateVolumeVars = () => {
        if (!speaker) {
            setVolumeIcon("󰝟")
            setVolumeLevel(0)
            setVolumePercent("—")
            setVolumeAppearance("muted")
            return
        }
        setVolumeIcon(getOsdIcon(speaker.volume, speaker.mute))
        setVolumeLevel(speaker.volume)
        setVolumePercent(`${Math.round(speaker.volume * 100)}`)
        setVolumeAppearance(speaker.mute || speaker.volume === 0 ? "muted" : "volume")
    }

    let volumeId = 0
    let muteId = 0
    const soltarAltavoz = () => {
        if (speaker && volumeId) speaker.disconnect(volumeId)
        if (speaker && muteId) speaker.disconnect(muteId)
    }
    const bindSpeaker = (next: AstalWp.Endpoint | null) => {
        soltarAltavoz()
        speaker = next
        volumeId = muteId = 0
        if (speaker) {
            volumeId = speaker.connect("notify::volume", () => {
                updateVolumeVars()
            })
            muteId = speaker.connect("notify::mute", () => {
                updateVolumeVars()
            })
        }
        updateVolumeVars()
    }
    bindSpeaker(speaker)
    // El audio vive toda la sesión y la tarjeta lo que dure su monitor.
    if (audio) crearCicloVida().conectarSenales(audio, ["notify::default-speaker"], () => bindSpeaker(audio.defaultSpeaker ?? null))
    onCleanup(soltarAltavoz)

    const win = (
        <window
            name="osd"
            namespace="osd"
            visible={anyOsdVisible}
            gdkmonitor={gdkmonitor}
            layer={Astal.Layer.OVERLAY}
            anchor={Astal.WindowAnchor.TOP}
            application={app}
            cssClasses={["osd-window"]}
            // Sin auto-ocultado el bar ya tiene zona exclusiva: el compositor nos
            // baja sus 38px, así que solo hace falta el hueco de 8.
            marginTop={createComputed(() => barAutoHideEnabled() && visibilidadBarra.visible() ? 46 : 8)}
        >
            <box orientation={Gtk.Orientation.HORIZONTAL} halign={Gtk.Align.CENTER}>
                {/* Todas las tarjetas viven en la misma superficie. La caja homogénea
                    las separa y mantiene centrado el grupo completo. */}
                <box orientation={Gtk.Orientation.HORIZONTAL} homogeneous spacing={12}>
                    <box
                        visible={osdVisible}
                        cssClasses={volumeAppearance((kind) => ["osd-container", `osd-${kind}`])}
                        orientation={Gtk.Orientation.HORIZONTAL}
                        halign={Gtk.Align.CENTER}
                        valign={Gtk.Align.START}
                        overflow={Gtk.Overflow.HIDDEN}
                        spacing={15}
                        $={(self: Gtk.Box) => { tarjetaVolumen = self }}
                    >
                        <label cssClasses={["osd-icon"]} label={volumeIcon} />
                        <box cssClasses={["osd-progress-container"]} valign={Gtk.Align.CENTER} hexpand>
                            {conMarcaEnPista(
                                <Gtk.ProgressBar
                                    cssClasses={["osd-progress"]}
                                    fraction={volumeLevel}
                                    valign={Gtk.Align.CENTER}
                                    hexpand
                                /> as Gtk.ProgressBar,
                                marcaDulce, { tirador: 0, clase: "punto-dulce" },
                            )}
                        </box>
                        <label cssClasses={["osd-percentage"]} label={volumePercent} />
                    </box>
                    <box
                        visible={brightnessOsdVisible}
                        cssClasses={["osd-container", "osd-brightness"]}
                        orientation={Gtk.Orientation.HORIZONTAL}
                        halign={Gtk.Align.CENTER}
                        valign={Gtk.Align.START}
                        overflow={Gtk.Overflow.HIDDEN}
                        spacing={15}
                        $={(self: Gtk.Box) => { tarjetaBrillo = self }}
                    >
                        <label cssClasses={["osd-icon"]} label={brightnessIcon} />
                        <box cssClasses={["osd-progress-container"]} valign={Gtk.Align.CENTER} hexpand>
                            <Gtk.ProgressBar
                                cssClasses={["osd-progress"]}
                                fraction={brightness}
                                valign={Gtk.Align.CENTER}
                                hexpand
                            />
                        </box>
                        <label cssClasses={["osd-percentage"]} label={brightnessPercent} />
                    </box>
                    <TarjetaMicrofonoOSD
                        onSetup={(self) => { tarjetaMicrofono = self }}
                    />
                </box>
            </box>
        </window>
    )

    recalcularRegionEntrada = clipWindowInputToContent(
        win,
        [tarjetaVolumen, tarjetaBrillo, tarjetaMicrofono],
        {
            radioEsquinas: RADIO_ESQUINAS_OSD,
            vaciarAlMapear: true,
        },
    )
    onCleanup(osdVisible.subscribe(actualizarRegionEntrada))
    onCleanup(brightnessOsdVisible.subscribe(actualizarRegionEntrada))
    onCleanup(micOsdVisible.subscribe(actualizarRegionEntrada))

    return win
}
