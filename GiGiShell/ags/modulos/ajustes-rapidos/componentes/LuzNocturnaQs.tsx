import { Gtk } from "ags/gtk4"
import { onCleanup } from "ags"
import { InlineEditableValue } from "../../../componentes/InlineEditableValue"
import Interruptor from "../../../componentes/Interruptor"
import { nightLightTemp, nightOn, setManualTemp, toggleNightNow } from "../../../servicios/pantalla/service"
import {
  posicionDeTemperatura, temperaturaDePosicion, TEMPERATURA_MANUAL_MIN, TEMPERATURA_MANUAL_MAX,
} from "../../../servicios/pantalla/temperaturaManual"
import { makeScale } from "./escala"

export default function LuzNocturnaQs() {
  const escala = makeScale(
    ["qs-slider", "temperature"],
    () => posicionDeTemperatura(nightLightTemp.get()),
    (valor) => setManualTemp(temperaturaDePosicion(valor)),
    (cambio) => onCleanup(nightLightTemp.subscribe(cambio)),
  )

  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={2} cssClasses={["qs-night-light-block"]}>
      <box spacing={7}>
        <label cssClasses={["qs-section-icon"]} label="󰌾" />
        <label cssClasses={["qs-section-label"]} label="Luz nocturna" hexpand halign={Gtk.Align.START} />
        <InlineEditableValue
          display={nightLightTemp((temperatura) => `${temperatura}K`)}
          getValue={() => nightLightTemp.get()}
          onCommit={setManualTemp}
          min={TEMPERATURA_MANUAL_MIN}
          max={TEMPERATURA_MANUAL_MAX}
          maxLength={4}
          labelClass="qs-section-pct"
          tooltip=""
          widthRequest={40}
          centrado
        />
        <Interruptor activo={nightOn} alAlternar={toggleNightNow} />
      </box>
      {escala}
    </box>
  )
}
