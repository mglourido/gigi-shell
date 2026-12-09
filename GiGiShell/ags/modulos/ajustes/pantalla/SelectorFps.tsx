import { DisplaySelect } from "../../../servicios/pantalla/controls"
import { FilaSelector } from "../componentes"
import { OPCIONES_FPS_ANIMACIONES } from "../preferences"
import textos from "../../../textos/ajustes/pantalla.json" with { type: "json" }
import { formatearTexto } from "../../../textos/formatear.ts"

const etiqueta = (fps: number) => formatearTexto(textos.globales.fps.opcion, { fps })

/** Desplegable de un techo de fps de animaciones (Fluidez y juegos). Ver `servicios/pantalla/fps.ts`. */
export default function SelectorFps({ titulo, descripcion, valor, alElegir }: {
  titulo: string
  descripcion: string
  valor: any
  alElegir: (fps: number) => void
}) {
  return (
    <FilaSelector titulo={titulo} informacion={descripcion}>
      <DisplaySelect compact={false}
        current={valor(etiqueta)}
        options={valor((actual: number) => OPCIONES_FPS_ANIMACIONES.map((fps) => ({
          label: etiqueta(fps), value: String(fps), active: fps === actual,
        })))}
        onSelect={(value) => alElegir(Number(value))}
      />
    </FilaSelector>
  )
}
