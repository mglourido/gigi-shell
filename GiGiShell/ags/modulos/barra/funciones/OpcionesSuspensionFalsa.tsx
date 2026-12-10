import { With, createComputed } from "ags"
import { Gtk } from "ags/gtk4"
import {
  sfBloquear,
  sfMinutosSuspensionReal,
  setSfBloquear,
  setSfMinutosSuspensionReal,
} from "../../../servicios/energia/powerState"
import {
  plazoSuprimidoPorWakeUp,
  segundosParaSuspensionReal,
} from "../../../servicios/energia/suspensionFalsa"
import {
  MAXIMO_MINUTOS,
  formatearTiempoRestante,
} from "../../../servicios/energia/tiempoMantenerDespierto"
import FilaMinutos from "./FilaMinutos"
import SubInterruptor from "./SubInterruptor"

// Desplegable de «Suspensión falsa»: el plazo hasta la suspensión REAL y el bloqueo.
//
// Va FUERA del <button> de la fila (lo monta FilaFuncion aparte), por lo mismo que
// OpcionesMantenerDespierto: dentro, cualquier clic en el campo de minutos o en el
// interruptor llegaría también al botón de la fila y SALDRÍA de la suspensión falsa —
// justo lo contrario de lo que el usuario acaba de pedir.

/** Lo que va a pasar con el plazo, dicho con todas las letras. El chip de la fila es
 *  demasiado corto para explicarlo y un plazo que calladamente no se cumple —el caso del
 *  Wake up vivo— es peor que no ofrecer plazo ninguno. */
const textoPlazo = createComputed(
  [segundosParaSuspensionReal, plazoSuprimidoPorWakeUp, sfMinutosSuspensionReal],
  (restante: number | null, suprimido: boolean, minutos: number) => {
    if (suprimido) return "En pausa: hay un Wake up activo"
    if (minutos <= 0) return "No se suspenderá de verdad"
    if (restante === null) return `Suspensión real tras ${minutos} min`
    return `Suspensión real en ${formatearTiempoRestante(restante)}`
  },
)

export default function OpcionesSuspensionFalsa() {
  return (
    <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["fn-menu-expand"]} spacing={2}>
      {/* 0 = nunca, y el campo lo enseña como ∞ (un «0» a la vista se lee como «suspende ya»,
          que es lo contrario). `setSfMinutosSuspensionReal` ya acota a 1440 y degrada lo no
          numérico a 0: la UI no replica el techo, porque dos validaciones del mismo campo
          acaban discrepando y la de la UI es la que nadie prueba. */}
      <FilaMinutos
        etiqueta="Suspender tras"
        display={sfMinutosSuspensionReal((minutos: number) => (minutos > 0 ? String(minutos) : "∞"))}
        sinLimite={sfMinutosSuspensionReal((minutos: number) => minutos <= 0)}
        leer={() => sfMinutosSuspensionReal.get()}
        alConfirmar={setSfMinutosSuspensionReal}
        maximo={MAXIMO_MINUTOS}
        tooltip={"Minutos hasta suspender DE VERDAD.\nVacío o 0 = nunca."}
      />

      <box cssClasses={["fn-menu-subrow"]} spacing={6}>
        <With value={textoPlazo}>
          {(texto: string) => (
            <label
              cssClasses={["fn-menu-sublabel", "fn-menu-nota"]}
              label={texto}
              xalign={0}
              hexpand
              wrap
              maxWidthChars={26}
            />
          )}
        </With>
      </box>

      <SubInterruptor
        etiqueta="Bloquear"
        activo={sfBloquear}
        alternar={() => setSfBloquear(!sfBloquear.get())}
        tooltip={
          "Pide la contraseña al volver.\n" +
          "Es además la PUERTA DE SALIDA: con la pantalla apagada por nosotros, hypridle no\n" +
          "avisa de nada y es el desbloqueo lo que devuelve el escritorio.\n" +
          "Sin bloqueo, la única salida es el atajo de teclado."
        }
      />
    </box>
  )
}
