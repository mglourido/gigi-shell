import { ejecutar } from "../../utilidades/ejecutar"
import { sfSustituirReal } from "./powerState"
import { alternarSuspensionFalsa, entrarSuspensionFalsa } from "./suspensionFalsa"
import { rutaScriptHypr } from "../../utilidades/rutaScriptHypr"

export type IdAccionEnergia = "lock" | "logout" | "suspend" | "fake-suspend" | "shutdown" | "hibernate" | "reboot"

function guion(nombre: string, ...argumentos: string[]) {
  return ejecutar([rutaScriptHypr(nombre), ...argumentos])
}

/** Entrada común del menú y del IPC. Los llamadores externos conservan su propia reserva. */
export function solicitarSuspension(): "real" | "falsa" {
  if (sfSustituirReal.get()) {
    void entrarSuspensionFalsa().catch((e) => console.error("[suspend] suspensión falsa falló:", e))
    return "falsa"
  }
  void guion("accion-energia.sh", "suspend").catch((e) => console.error("[suspend] falló:", e))
  return "real"
}

export async function ejecutarAccionEnergia(accion: IdAccionEnergia) {
  switch (accion) {
    case "lock": return guion("bloquear.sh")
    case "logout": return ejecutar(["hyprctl", "dispatch", "hl.dsp.exit()"])
    case "suspend": return solicitarSuspension()
    case "fake-suspend": return alternarSuspensionFalsa()
    // El guion aplica las guardas de energía y avisa si bloquean la acción.
    case "shutdown": return guion("accion-energia.sh", "poweroff")
    case "hibernate": return guion("accion-energia.sh", "hibernate")
    case "reboot": return guion("accion-energia.sh", "reboot")
  }
}
