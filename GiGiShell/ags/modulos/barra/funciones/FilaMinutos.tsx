import { type Accessor } from "ags"
import { Gtk } from "ags/gtk4"
import { InlineEditableValue } from "../../../componentes/InlineEditableValue"

// Fila «etiqueta … valor min» de los desplegables del menú del logo Arch (Wake up y
// Suspensión falsa). El valor es el campo estándar de Quick Settings: un número que se
// vuelve entrada al pulsarlo. 0 es «sin límite» y se muestra como ∞. `display` es el texto
// del valor (cada ajuste decide cómo pinta el 0) y `alConfirmar` recibe minutos enteros.
export default function FilaMinutos({
  etiqueta,
  display,
  sinLimite,
  leer,
  alConfirmar,
  maximo,
  tooltip,
}: {
  etiqueta: string
  display: any
  /** 0 = sin límite: el valor se enseña como ∞, que pide un cuerpo mayor (ver `.fn-menu-infinito`). */
  sinLimite: Accessor<boolean>
  leer: () => number
  alConfirmar: (minutos: number) => void
  maximo: number
  tooltip: string
}) {
  return (
    <box cssClasses={["fn-menu-subrow"]} spacing={4} valign={Gtk.Align.CENTER}>
      <label cssClasses={["fn-menu-sublabel"]} label={etiqueta} xalign={0} hexpand />
      <InlineEditableValue
        display={display}
        getValue={leer}
        onCommit={alConfirmar}
        min={0}
        max={maximo}
        maxLength={String(maximo).length}
        widthRequest={30}
        labelClass={sinLimite((sin: boolean) => (sin ? ["fn-menu-valor", "fn-menu-infinito"] : ["fn-menu-valor"]))}
        tooltip={tooltip}
        ceroEsVacio
      />
      <label cssClasses={["fn-menu-sublabel", "fn-menu-unidad"]} label="min" />
    </box>
  )
}
