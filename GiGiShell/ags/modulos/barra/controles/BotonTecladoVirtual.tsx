import { alternarVisibilidadTeclado } from "../../../servicios/dispositivos/tecladoVirtual"

/** Muestra u oculta el teclado en pantalla donde la app no lo pide sola. */
export default function BotonTecladoVirtual() {
  return (
    <button cssClasses={["bt-teclado-virtual"]} onClicked={() => void alternarVisibilidadTeclado()}>
      <label label="󰌌" />
    </button>
  )
}
