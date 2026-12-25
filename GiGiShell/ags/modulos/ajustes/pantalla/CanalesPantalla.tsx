import { Gtk } from "ags/gtk4"
import { createMemo, type Accessor } from "ags"
import { DisplaySelect } from "../../../servicios/pantalla/controls"
import { brightnessSupported } from "../../../servicios/pantalla/brightness"
import { TextoInformativo } from "../componentes"
import textos from "../../../textos/ajustes/pantalla.json" with { type: "json" }
import CampoNumerico from "./CampoNumerico.tsx"

export const TEMPERATURA_REGLA_PREDETERMINADA = 3500
const BRILLO_REGLA_PREDETERMINADO = 60

// "Apagar" (temp 0) no es redundante con "No cambiar" (temp null): el primero pisa el
// interruptor manual, el segundo se lo deja.
const MODOS_LUZ = [
  { label: textos.reglas.modos.noCambiar, value: "keep" },
  { label: textos.reglas.modos.encenderA, value: "on" },
  { label: textos.reglas.modos.apagar, value: "off" },
]
const MODOS_BRILLO = [
  { label: textos.reglas.modos.noCambiar, value: "keep" },
  { label: textos.reglas.modos.fijarEn, value: "set" },
]

/** Desplegable compacto de una tarjeta de regla o de modo. */
export function SelectorRegla({ opciones, valor, alSeleccionar }: {
  opciones: { label: string; value: string }[]
  valor: Accessor<string>
  alSeleccionar: (valor: string) => void
}) {
  return (
    <box
      cssClasses={["sp-rule-select"]}
      valign={Gtk.Align.CENTER}
      hexpand={false}
      halign={Gtk.Align.START}
    >
      <DisplaySelect
        listaFija
        current={valor((actual) => opciones.find((opcion) => opcion.value === actual)!.label)}
        options={valor((actual) => opciones.map((opcion) => ({
          ...opcion,
          active: opcion.value === actual,
        })))}
        onSelect={alSeleccionar}
      />
    </box>
  )
}

type Canales = { temp: number | null; brightness?: number | null }

/** Las filas «Luz nocturna» y «Brillo» que comparten las reglas horarias y los modos. Los
 *  derivados van por `createMemo`: ver «editarla mataba TODO AGS» en `servicios/pantalla/CLAUDE.md`. */
export default function CanalesPantalla({ actual, alCambiar }: {
  actual: Accessor<Canales>
  alCambiar: (cambios: Partial<Canales>) => void
}) {
  const modoLuz = createMemo(() => {
    const { temp } = actual()
    return temp == null ? "keep" : temp > 0 ? "on" : "off"
  })
  const modoBrillo = createMemo(() => actual().brightness == null ? "keep" : "set")
  const temperatura = createMemo(() => actual().temp || TEMPERATURA_REGLA_PREDETERMINADA)
  const brillo = createMemo(() => actual().brightness ?? BRILLO_REGLA_PREDETERMINADO)

  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={4}>
      <box spacing={6} valign={Gtk.Align.CENTER} cssClasses={["sp-rule-row"]}>
        <label cssClasses={["sp-rule-chan"]} label={textos.reglas.canales.luzNocturna} halign={Gtk.Align.START} />
        <SelectorRegla opciones={MODOS_LUZ} valor={modoLuz} alSeleccionar={(modo) =>
          alCambiar({ temp: modo === "keep" ? null : modo === "off" ? 0 : temperatura.get() })} />
        <box spacing={4} valign={Gtk.Align.CENTER} visible={modoLuz((modo) => modo === "on")}>
          <CampoNumerico valor={temperatura} minimo={1000} maximo={6500} caracteres={4} relleno={0} alConfirmar={(valor) => alCambiar({ temp: valor })} />
          <TextoInformativo label="K" />
        </box>
      </box>

      <box spacing={6} valign={Gtk.Align.CENTER} cssClasses={["sp-rule-row"]} visible={brightnessSupported}>
        <label cssClasses={["sp-rule-chan"]} label={textos.reglas.canales.brillo} halign={Gtk.Align.START} />
        <SelectorRegla opciones={MODOS_BRILLO} valor={modoBrillo} alSeleccionar={(modo) =>
          alCambiar({ brightness: modo === "keep" ? null : brillo.get() })} />
        <box spacing={4} valign={Gtk.Align.CENTER} visible={modoBrillo((modo) => modo === "set")}>
          <CampoNumerico valor={brillo} minimo={1} maximo={100} caracteres={3} relleno={0} alConfirmar={(valor) => alCambiar({ brightness: valor })} />
          <TextoInformativo label="%" />
        </box>
      </box>
    </box>
  )
}
