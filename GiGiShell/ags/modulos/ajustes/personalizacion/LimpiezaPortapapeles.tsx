import { BotonAjustes, FilaAjuste } from "../componentes"
import { limpiarPortapapeles } from "../../../servicios/sistema/portapapeles"
import textos from "../../../textos/ajustes/personalizacion.json" with { type: "json" }

/** Acción manual que comparte el mismo script que la limpieza al iniciar. */
export default function LimpiezaPortapapeles() {
  return (
    <FilaAjuste
      titulo={textos.portapapeles.limpiezaManual.titulo}
      informacion={textos.portapapeles.limpiezaManual.descripcion}
    >
      <BotonAjustes
        label={textos.portapapeles.limpiezaManual.boton}
        onClicked={limpiarPortapapeles}
      />
    </FilaAjuste>
  )
}
