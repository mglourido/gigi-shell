import { Gtk } from "ags/gtk4"
import { onCleanup } from "ags"
import Interruptor from "../../../componentes/Interruptor"
import { conectarCambioDeslizador } from "../../../utilidades/deslizador"
import { brightness } from "../../../estado/shell"
import {
  nightLightActive, nightLightTemp,
  saveDisplayConfig,
  setManualTemp,
  setNightLightManual,
} from "../../../servicios/pantalla/service"
import {
  posicionDeTemperatura, temperaturaDePosicion, TEMPERATURA_MANUAL_MIN, TEMPERATURA_MANUAL_MAX,
} from "../../../servicios/pantalla/temperaturaManual"
import { applyBrightness, brightnessSupported } from "../../../servicios/pantalla/brightness"
import { InlineEditableValue } from "../../../componentes/InlineEditableValue"
import { TarjetaAjustes, TextoInformativo, TituloAjuste } from "../componentes"
import textos from "../../../textos/ajustes/pantalla.json" with { type: "json" }

const acotar = (valor: number, minimo = 0, maximo = 1) =>
  Math.max(minimo, Math.min(maximo, valor))

function crearDeslizador(
  clases: string[],
  obtenerValor: () => number,
  establecerValor: (valor: number) => void,
  suscribir?: (callback: () => void) => (() => void) | void,
): Gtk.Scale {
  const ajuste = new Gtk.Adjustment({ lower: 0, upper: 1, stepIncrement: 0.01 })
  ajuste.value = acotar(obtenerValor())
  if (suscribir) {
    const desconectar = suscribir(() => { ajuste.value = acotar(obtenerValor()) })
    if (typeof desconectar === "function") onCleanup(desconectar)
  }
  const deslizador = new Gtk.Scale({
    orientation: Gtk.Orientation.HORIZONTAL,
    adjustment: ajuste,
    drawValue: false,
    hexpand: true,
    valign: Gtk.Align.CENTER,
  })
  deslizador.cssClasses = clases
  conectarCambioDeslizador(deslizador, (valor) => establecerValor(acotar(valor)))
  return deslizador
}

export default function ControlesLuz() {
  const deslizadorBrillo = crearDeslizador(
    ["qs-slider", "brightness"],
    () => brightness.get(),
    (valor) => { applyBrightness(valor); saveDisplayConfig() },
    (callback) => brightness.subscribe(callback),
  )
  const deslizadorTemperatura = crearDeslizador(
    ["qs-slider", "temperature"],
    () => posicionDeTemperatura(nightLightTemp.get()),
    (valor) => setManualTemp(temperaturaDePosicion(valor)),
    (callback) => nightLightTemp.subscribe(callback),
  )

  return (
    <TarjetaAjustes titulo={textos.grupos.brilloLuz} icono="󰃟">
      {/* `qs-display-panel`: la casilla del valor y el deslizador se ven como en la sección
          Pantalla de Quick Settings (ver `.sp-content .qs-display-panel` en `_ajustes.scss`). */}
      <box orientation={Gtk.Orientation.VERTICAL} spacing={4} cssClasses={["dev-row", "qs-display-panel"]} visible={brightnessSupported}>
        <box spacing={8} valign={Gtk.Align.CENTER}>
          <TituloAjuste label={textos.brillo.titulo} hexpand halign={Gtk.Align.START} />
          <InlineEditableValue
            display={brightness((valor: number) => `${Math.round(valor * 100)} %`)}
            getValue={() => brightness.get() * 100}
            onCommit={(valor) => { applyBrightness(valor / 100); saveDisplayConfig() }}
            min={0}
            max={100}
            labelClass="qs-section-pct"
            tooltip=""
            widthRequest={44}
            centrado
          />
        </box>
        {deslizadorBrillo}
      </box>

      <box orientation={Gtk.Orientation.VERTICAL} spacing={4} cssClasses={["dev-row", "qs-display-panel"]}>
        <box spacing={8} valign={Gtk.Align.CENTER}>
          <TituloAjuste label={textos.luzNocturna.titulo} hexpand halign={Gtk.Align.START} />
          <InlineEditableValue
            display={nightLightTemp((valor: number) => `${valor}K`)}
            getValue={() => nightLightTemp.get()}
            onCommit={setManualTemp}
            min={TEMPERATURA_MANUAL_MIN}
            max={TEMPERATURA_MANUAL_MAX}
            maxLength={4}
            labelClass="qs-section-pct"
            tooltip=""
            widthRequest={48}
            centrado
          />
          <Interruptor
            activo={nightLightActive}
            alAlternar={() => setNightLightManual(!nightLightActive.get())}
          />
        </box>
        {deslizadorTemperatura}
        <TextoInformativo label={textos.luzNocturna.descripcion} halign={Gtk.Align.START} wrap xalign={0} />
      </box>
    </TarjetaAjustes>
  )
}
