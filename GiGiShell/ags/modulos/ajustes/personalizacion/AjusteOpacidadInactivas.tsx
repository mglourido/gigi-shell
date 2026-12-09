// modulos/ajustes/personalizacion/AjusteOpacidadInactivas.tsx
//
// Desplegable de tres valores de la transparencia de las ventanas al perder el foco.
// Solo toca la opacidad INACTIVA; lo aplica hypr/gigishell/ventanas.lua.
import { FilaSelector } from "../componentes"
import { DisplaySelect } from "../../../servicios/pantalla/controls"
import {
  opacidadVentanasInactivas,
  setOpacidadVentanasInactivas,
  type ModoOpacidadInactivas,
} from "../preferences"
import textos from "../../../textos/ajustes/personalizacion.json" with { type: "json" }

const t = textos.ventanas.opacidadInactivas

const OPCIONES: { valor: ModoOpacidadInactivas, etiqueta: string }[] = [
  { valor: "desactivado", etiqueta: t.opciones.desactivado },
  { valor: "predeterminado", etiqueta: t.opciones.predeterminado },
  { valor: "activado", etiqueta: t.opciones.activado },
]

export default function AjusteOpacidadInactivas() {
  return (
    <FilaSelector titulo={t.titulo} informacion={t.descripcion}>
      <DisplaySelect compact={false}
        current={opacidadVentanasInactivas((actual) => t.opciones[actual])}
        options={opacidadVentanasInactivas((actual) => OPCIONES.map(({ valor, etiqueta }) => ({
          value: valor, label: etiqueta, active: valor === actual,
        })))}
        onSelect={(valor) => setOpacidadVentanasInactivas(valor as ModoOpacidadInactivas)}
      />
    </FilaSelector>
  )
}
