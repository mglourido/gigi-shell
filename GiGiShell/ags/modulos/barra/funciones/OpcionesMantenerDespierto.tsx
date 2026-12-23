import { Gtk } from "ags/gtk4"
import {
  bloquearApagado,
  fijarBloquearApagado,
  fijarMantenerPantallaActiva,
  fijarMinutosMantenerDespierto,
  fijarSuspensionFalsaAlVencer,
  mantenerPantallaActiva,
  minutosMantenerDespierto,
  suspensionFalsaAlVencer,
} from "../../../servicios/energia/mantenerDespierto"
import { sfSustituirReal } from "../../../servicios/energia/powerState"
import { MAXIMO_MINUTOS } from "../../../servicios/energia/tiempoMantenerDespierto"
import FilaMinutos from "./FilaMinutos"
import SubInterruptor from "./SubInterruptor"

export default function OpcionesMantenerDespierto() {
  return (
    <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["fn-menu-expand"]} spacing={2}>
      <FilaMinutos
        etiqueta="Duración"
        display={minutosMantenerDespierto((texto: string) => texto || "∞")}
        sinLimite={minutosMantenerDespierto((texto: string) => !texto)}
        leer={() => Number(minutosMantenerDespierto.get()) || 0}
        alConfirmar={(minutos: number) => fijarMinutosMantenerDespierto(minutos > 0 ? String(minutos) : "")}
        maximo={MAXIMO_MINUTOS}
        tooltip={"Minutos que el PC seguirá despierto.\nVacío = sin límite."}
      />

      <SubInterruptor
        etiqueta="Pantalla"
        activo={mantenerPantallaActiva}
        alternar={() => fijarMantenerPantallaActiva(!mantenerPantallaActiva.get())}
        tooltip={"También impide que la pantalla se apague y bloquee.\nSin esto, solo se evita la suspensión."}
      />

      <SubInterruptor
        etiqueta="Bloquear apagado"
        activo={bloquearApagado}
        alternar={() => fijarBloquearApagado(!bloquearApagado.get())}
      />

      {/*
        «Al vencer la inactividad, entrar en suspensión falsa».

        Sin esto, el Wake up solo VETA: a los 20 min hypridle pide suspender, idle-action.sh
        se traga la acción y el equipo se queda encendido y a la vista, gastando. Con la
        opción puesta ese mismo momento entra en suspensión falsa — pantalla apagada, sesión
        bloqueada, escritorio quieto— y el Wake up sigue cumpliendo su promesa, porque nada
        se detiene: la descarga, la compilación y el SSH siguen vivos.

        Es un AJUSTE y se persiste (fichero propio; ver mantenerDespierto.ts): el Wake up se
        apaga en cada arranque a propósito, pero cómo debe comportarse cuando se encienda no
        hay por qué recordárselo cada vez.
      */}
      {/* Con «usar la suspensión falsa en lugar de la real» puesto (Ajustes > Energía) esto
          YA PASA SIEMPRE, con Wake up o sin él: aquel ajuste es más general. La fila se
          deshabilita y el tooltip lo dice, en vez de dejar un interruptor que se puede
          apagar y no cambia nada — que es la clase de mentira silenciosa que más cuesta
          depurar después. El valor guardado no se toca: al apagar el sustituto vuelve a
          mandar lo que el usuario tuviera aquí. */}
      <SubInterruptor
        etiqueta="Susp. falsa al vencer"
        activo={suspensionFalsaAlVencer}
        alternar={() => fijarSuspensionFalsaAlVencer(!suspensionFalsaAlVencer.get())}
        sensible={sfSustituirReal((sustituye: boolean) => !sustituye)}
        tooltip={sfSustituirReal((sustituye: boolean) => sustituye
          ? "Ya está pasando siempre: en Ajustes > Energía está puesto «usar la\n" +
            "suspensión falsa en lugar de la real», que se aplica a toda la\n" +
            "inactividad, haya Wake up o no."
          : "Al vencer la inactividad, en vez de no hacer nada, entra en suspensión falsa:\n" +
            "el equipo parece apagado pero NO se suspende — descargas, compilaciones y\n" +
            "sesiones SSH siguen vivas. Se sale desbloqueando o con el atajo.")}
      />
    </box>
  )
}
