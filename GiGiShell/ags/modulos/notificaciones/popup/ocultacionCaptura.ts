// Oculta la ventana durante una captura de monitor. La pila conserva sus avisos
// y el plazo devuelve la ventana si el script termina antes de pedirlo.
import { createState } from "ags"
import GLib from "gi://GLib"

const TOPE_OCULTACION_MS = 5000

const [popupsOcultosPorCaptura, setOcultos] = createState(false)
export { popupsOcultosPorCaptura }

let temporizadorTope: number | null = null

function cancelarTope(): void {
  if (temporizadorTope === null) return
  GLib.source_remove(temporizadorTope)
  temporizadorTope = null
}

export function ocultarPopupsParaCaptura(): void {
  cancelarTope()
  temporizadorTope = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TOPE_OCULTACION_MS, () => {
    temporizadorTope = null
    setOcultos(false)
    return GLib.SOURCE_REMOVE
  })
  setOcultos(true)
}

export function mostrarPopupsTrasCaptura(): void {
  cancelarTope()
  setOcultos(false)
}
