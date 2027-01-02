import Interruptor from "../../../componentes/Interruptor"
import FilaAjuste from "./FilaAjuste"
import protegido from "./protegido"

type PropiedadesAjusteInterruptor = {
  titulo: any
  informacion?: any
  activo: any
  alAlternar: () => void
  maxCaracteresInformacion?: number
  expandirInformacion?: boolean
  visible?: any
  sensible?: any
}

/** Fila reutilizable para una preferencia booleana dentro de una tarjeta. */
export default function AjusteInterruptor({
  titulo,
  informacion,
  activo,
  alAlternar,
  maxCaracteresInformacion,
  expandirInformacion,
  visible,
  sensible,
}: PropiedadesAjusteInterruptor) {
  // Es la fila booleana compartida por la mayoría de Ajustes. Si una preferencia vieja
  // alimenta mal el control, aislarla aquí evita sustituir toda su sección.
  const nombre = typeof titulo === "string" ? `interruptor «${titulo}»` : "interruptor de Ajustes"
  return protegido(nombre, () => (
      <FilaAjuste titulo={titulo} informacion={informacion} visible={visible}
        maxCaracteresInformacion={maxCaracteresInformacion}
        expandirInformacion={expandirInformacion}>
        <Interruptor activo={activo} alAlternar={alAlternar} sensible={sensible ?? true} />
      </FilaAjuste>
    ))
}
