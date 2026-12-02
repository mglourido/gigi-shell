import { createComputed, createState, onCleanup, type Accessor } from "ags"
import { Gtk } from "ags/gtk4"

// Lo que tarda en desarmarse si no llega la segunda pulsación: lo justo para leer el aviso.
const CONFIRMAR_MS = 4000

type PropiedadesBotonConfirmar = {
  etiqueta: string
  /** Texto mientras espera la segunda pulsación («Pulsa otra vez para…»). */
  etiquetaConfirmar: string
  alConfirmar: () => void
  /** Mientras la acción corre, el botón se bloquea y enseña `etiquetaOcupado`. */
  ocupado?: Accessor<boolean>
  etiquetaOcupado?: string
  [propiedad: string]: any
}

/**
 * Botón de acción destructiva en dos pulsaciones: la primera lo arma (cambia el texto y se pinta
 * en rojo) y la segunda, antes de CONFIRMAR_MS, ejecuta. Sin diálogo modal: el segundo clic ES la
 * confirmación, como «Borrar historial» de Notificaciones.
 */
export default function BotonConfirmar({
  etiqueta, etiquetaConfirmar, alConfirmar, ocupado, etiquetaOcupado, ...propiedades
}: PropiedadesBotonConfirmar) {
  const [armado, setArmado] = createState(false)
  let temporizador: ReturnType<typeof setTimeout> | null = null
  const desarmar = () => {
    if (temporizador !== null) clearTimeout(temporizador)
    temporizador = null
    setArmado(false)
  }
  onCleanup(desarmar)

  const pulsar = () => {
    if (ocupado?.get()) return
    if (!armado.get()) {
      setArmado(true)
      temporizador = setTimeout(() => { temporizador = null; setArmado(false) }, CONFIRMAR_MS)
      return
    }
    desarmar()
    alConfirmar()
  }

  const texto = createComputed(() => ocupado?.() ? (etiquetaOcupado ?? etiqueta)
    : armado() ? etiquetaConfirmar : etiqueta)
  return (
    <button
      halign={Gtk.Align.START}
      sensitive={ocupado ? ocupado((o) => !o) : true}
      {...propiedades}
      cssClasses={armado((a) => a ? ["sp-add-rule", "confirmar"] : ["sp-add-rule"])}
      onClicked={pulsar}
    >
      <label label={texto} />
    </button>
  )
}
