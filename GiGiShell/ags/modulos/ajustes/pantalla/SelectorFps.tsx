import { Gtk } from "ags/gtk4"
import { DisplaySelect } from "../../../servicios/pantalla/controls"
import { TextoInformativo } from "../componentes"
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
    <box orientation={Gtk.Orientation.VERTICAL} spacing={2}>
      <TextoInformativo label={titulo} halign={Gtk.Align.START} />
      <DisplaySelect compact={false}
        current={valor(etiqueta)}
        options={valor((actual: number) => OPCIONES_FPS_ANIMACIONES.map((fps) => ({
          label: etiqueta(fps), value: String(fps), active: fps === actual,
        })))}
        onSelect={(value) => alElegir(Number(value))}
      />
      <TextoInformativo label={descripcion} halign={Gtk.Align.START} wrap xalign={0} />
    </box>
  )
}
