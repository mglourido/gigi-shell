import { Gtk } from "ags/gtk4"
import { createState, For, With, createComputed, onCleanup } from "ags"
import Interruptor from "../../componentes/Interruptor"
import { quickSettingsVisible, qsView, brightness } from "../../estado/shell"
import { applyBrightness, brightnessSupported } from "../../servicios/pantalla/brightness"
import {
  matchScalePreset,
  resolutionOptions,
  refreshOptions,
  SCALE_PRESETS,
} from "../../servicios/pantalla/modes"
import {
  monitors,
  saveDisplayConfig,
  applyPatch,
  acquirePoll,
  releasePoll,
} from "../../servicios/pantalla/service"
import { DisplaySelect } from "../../componentes/DisplaySelect"
import { InlineEditableValue } from "../../componentes/InlineEditableValue"
import conMarcaEnPista from "../../componentes/conMarcaEnPista"
import { DIM_FLOOR } from "../../servicios/pantalla/atenuacion"
import LuzNocturnaQs from "./componentes/LuzNocturnaQs"
import ModosPantallaQs from "./componentes/ModosPantallaQs"
import QsMenuHeader from "./componentes/QsMenuHeader"
import { makeScale } from "./componentes/escala"

// ── Pantalla y brillo ────────────────────────────────────────────────────────

export default function QsDisplayMenu({ onBack }: { onBack: () => void }) {
  const [selectedName, setSelectedName] = createState<string>("")

  // El poller de monitores vive en display/service (ref-counted, compartido con
  // la sección Pantalla de Ajustes). Este menú lo adquiere solo con QS abierto Y
  // en la vista "display", y lo libera al salir. Una sola vez cada cosa: hay un menú por monitor y se
  // reevalúa con cada cambio de vista, y soltar sin haber pedido paraba el sondeo de Ajustes > Pantalla.
  let sondeando = false
  const sondear = (quiere: boolean) => {
    if (quiere === sondeando) return
    sondeando = quiere
    if (quiere) acquirePoll()
    else releasePoll()
  }
  const evalPoll = () => sondear(quickSettingsVisible.get() && qsView.get() === "display")
  onCleanup(quickSettingsVisible.subscribe(evalPoll))
  onCleanup(qsView.subscribe(evalPoll))
  // Un monitor que se va con su vista abierta se lleva también su sondeo.
  onCleanup(() => sondear(false))

  // Corrige la selección si el monitor elegido desaparece (desconexión) o si aún
  // no hay ninguno: cae al enfocado o al primero.
  const fixSelection = () => {
    const list = monitors.get()
    if (list.length && !list.some((m: any) => m.name === selectedName.get())) {
      const f = list.find((m: any) => m.focused) || list[0]
      setSelectedName(f ? f.name : "")
    }
  }
  onCleanup(monitors.subscribe(fixSelection))
  fixSelection()

  const selected = createComputed(() => {
    const list = monitors()
    const name = selectedName()
    return list.find((m: any) => m.name === name) || null
  })

  const enabledCount = () => monitors().filter((m: any) => !m.disabled).length
  const canDisable = (mon: any) => mon.disabled || enabledCount() > 1

  const brightScale = makeScale(
    ["qs-slider", "brightness"],
    () => brightness.get(),
    (v) => {
      applyBrightness(v)
      saveDisplayConfig()
    },
    (cb) => onCleanup(brightness.subscribe(cb)),
  )

  return (
    <overlay cssClasses={["display-select-host"]} hexpand>
    <box cssClasses={["qs-display-menu"]} orientation={Gtk.Orientation.VERTICAL} spacing={5} hexpand>
      <QsMenuHeader title="Pantalla" onBack={onBack} />

      {/* Selector de monitor — innecesario si solo hay una pantalla. */}
      <With value={createComputed(() => monitors().length > 1)}>
        {(hasMultipleMonitors: boolean) => hasMultipleMonitors && (
          <box orientation={Gtk.Orientation.VERTICAL} spacing={5}>
            <label
              cssClasses={["qs-dropdown-header", "qs-display-detected-title"]}
              label="PANTALLAS DETECTADAS"
              halign={Gtk.Align.START}
              marginStart={10}
              marginEnd={10}
            />
            <box cssClasses={["qs-display-monitor-tabs"]} spacing={6} marginStart={10} marginEnd={10}>
              {/* Indexado por conector: `monitors` se repuebla con objetos NUEVOS en
                  cada sondeo de `hyprctl monitors -j` (cada 2 s mientras esta vista
                  está abierta), así que sin clave bastaba mover el foco de pantalla
                  para rehacer todas las pastillas. El punto de foco es lo único que
                  cambia, y por eso se lee del state en vez del objeto capturado.
                  Con una sola pantalla la lista vale vacía: al desechar el <With> esta rama, gnim
                  aún avisa una vez al <For>, que crearía una pastilla que ya no limpia nadie. */}
              <For each={monitors((lista: any[]) => lista.length > 1 ? lista : [])} id={(m: any) => m.name}>
                {(m: any) => (
                  <button
                    cssClasses={selectedName((n) => n === m.name ? ["qs-display-monitor-pill", "active"] : ["qs-display-monitor-pill"])}
                    onClicked={() => setSelectedName(m.name)}
                  >
                    <box spacing={5} valign={Gtk.Align.CENTER}>
                      <label
                        cssClasses={["qs-display-monitor-dot"]}
                        label="●"
                        visible={monitors((lista: any[]) =>
                          !!lista.find((actual: any) => actual.name === m.name)?.focused)}
                      />
                      <label label={m.name} ellipsize={3} maxWidthChars={14} />
                    </box>
                  </button>
                )}
              </For>
            </box>
          </box>
        )}
      </With>

      {/* Gestión del monitor seleccionado */}
      <box cssClasses={["qs-section", "qs-display-panel"]} orientation={Gtk.Orientation.VERTICAL} spacing={6}
        visible={createComputed(() => monitors().length > 1)}>
        {/* Encendido */}
        <box spacing={6} visible={createComputed(() => monitors().length > 1)}>
          <label cssClasses={["qs-section-icon"]} label="󰍹" />
          <label cssClasses={["qs-section-label"]} label="Encendido" hexpand halign={Gtk.Align.START} />
          <Interruptor
            activo={createComputed(() => { const s = selected(); return s ? !s.disabled : false })}
            alAlternar={() => {
              const s = selected(); if (!s) return
              if (!s.disabled && !canDisable(s)) return // guarda: no apagar el último activo
              applyPatch(s, { enabled: s.disabled })
            }}
          />
        </box>

        {/* Controles (ocultos si el monitor está apagado) */}
        <box orientation={Gtk.Orientation.VERTICAL} spacing={3}
          visible={createComputed(() => { const s = selected(); return !!s && !s.disabled })}>

          {/* Los ajustes de modo solo son útiles al gestionar varias pantallas. */}
          <With value={createComputed(() => monitors().length > 1)}>
            {(hasMultipleMonitors: boolean) => hasMultipleMonitors && (
              <box orientation={Gtk.Orientation.VERTICAL} spacing={3}>
                {/* Resolución (lista general — Hyprland acepta modos no nativos) */}
                <box orientation={Gtk.Orientation.VERTICAL} spacing={0} cssClasses={["qs-display-compact-field"]}>
                  <label cssClasses={["qs-dropdown-header"]} label="RESOLUCIÓN" halign={Gtk.Align.START} />
                  <DisplaySelect
                    compact
                    current={createComputed(() => { const s = selected(); return s ? `${s.width}×${s.height}` : "—" })}
                    options={createComputed(() => {
                      const s = selected()
                      if (!s || s.disabled) return []
                      return resolutionOptions(s.availableModes).map(o => ({
                        label: o.label, value: o.key, active: s.width === o.w && s.height === o.h,
                      }))
                    })}
                    onSelect={(value) => {
                      const s = selected(); if (!s) return
                      applyPatch(s, { mode: `${value}@${s.refreshRate.toFixed(2)}Hz` })
                    }}
                  />
                </box>

                {/* Frecuencia */}
                <box orientation={Gtk.Orientation.VERTICAL} spacing={0} cssClasses={["qs-display-compact-field"]}>
                  <label cssClasses={["qs-dropdown-header"]} label="FRECUENCIA" halign={Gtk.Align.START} />
                  <DisplaySelect
                    compact
                    current={createComputed(() => { const s = selected(); return s ? `${Math.round(s.refreshRate)} Hz` : "—" })}
                    options={createComputed(() => {
                      const s = selected()
                      if (!s || s.disabled) return []
                      return refreshOptions(s.availableModes).map(o => ({
                        label: `${o.hz} Hz`, value: o.raw, active: Math.round(s.refreshRate) === o.hz,
                      }))
                    })}
                    onSelect={(value) => {
                      const s = selected(); if (!s) return
                      applyPatch(s, { mode: `${s.width}x${s.height}@${value}Hz` })
                    }}
                  />
                </box>

                {/* Escala */}
                <box orientation={Gtk.Orientation.VERTICAL} spacing={0} cssClasses={["qs-display-compact-field"]}>
                  <label cssClasses={["qs-dropdown-header"]} label="ESCALA" halign={Gtk.Align.START} />
                  <DisplaySelect
                    compact
                    current={createComputed(() => { const s = selected(); return s ? matchScalePreset(s.scale).toFixed(2) : "—" })}
                    options={createComputed(() => {
                      const s = selected()
                      if (!s || s.disabled) return []
                      const cur = matchScalePreset(s.scale)
                      return SCALE_PRESETS.map(sc => ({ label: sc.toFixed(2), value: String(sc), active: sc === cur }))
                    })}
                    onSelect={(value) => {
                      const s = selected(); if (!s) return
                      applyPatch(s, { scale: Number(value) })
                    }}
                  />
                </box>
              </box>
            )}
          </With>

          {/* Duplicar (mirror) — solo con 2+ monitores */}
          <box orientation={Gtk.Orientation.VERTICAL} spacing={0} cssClasses={["qs-display-compact-field"]}
            visible={createComputed(() => monitors().length > 1)}>
            <label cssClasses={["qs-dropdown-header"]} label="DUPLICAR EN" halign={Gtk.Align.START} />
            <DisplaySelect
              compact
              current={createComputed(() => {
                const s = selected()
                return s && s.mirrorOf && s.mirrorOf !== "none" ? s.mirrorOf : "Ninguno"
              })}
              options={createComputed(() => {
                const s = selected()
                if (!s) return []
                const noMirror = !s.mirrorOf || s.mirrorOf === "none"
                const opts = [{ label: "Ninguno", value: "none", active: noMirror }]
                for (const m of monitors()) {
                  if (m.name === s.name) continue
                  opts.push({ label: m.name, value: m.name, active: s.mirrorOf === m.name })
                }
                return opts
              })}
              onSelect={(value) => {
                const s = selected(); if (!s) return
                applyPatch(s, { mirrorOf: value })
              }}
            />
          </box>
        </box>
      </box>

      {/* Brillo + Luz nocturna. El brillo solo se muestra si hay backend (panel interno o
          DDC/CI); ver `display/brightness.ts`. */}
      <box cssClasses={["qs-section", "qs-display-panel"]} orientation={Gtk.Orientation.VERTICAL} spacing={6}>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={0} visible={brightnessSupported}>
          <box spacing={7}>
            <label cssClasses={["qs-section-icon"]} label="󰃟" />
            <label cssClasses={["qs-section-label"]} label="Brillo" hexpand halign={Gtk.Align.START} />
            <InlineEditableValue
              display={brightness((v) => `${Math.round(v * 100)}`)}
              getValue={() => brightness.get() * 100}
              onCommit={(value) => {
                applyBrightness(value / 100)
                saveDisplayConfig()
              }}
              min={0} max={100}
              labelClass="qs-section-pct"
              tooltip=""
              widthRequest={28}
              centrado
            />
          </box>
          {conMarcaEnPista(brightScale, DIM_FLOOR, { desfaseY: 2 })}
        </box>

        <LuzNocturnaQs />
        <ModosPantallaQs />
      </box>
    </box>
    </overlay>
  )
}
