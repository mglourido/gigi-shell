import type { EfectorSuspensionFalsa } from "./efectores"
import { fijarModoTlpSuspensionFalsa } from "../tlpAuto"
import { sfPerfilTlp } from "../powerState"

export const efectorTlp: EfectorSuspensionFalsa = {
  nombre: "tlp",
  aplicar() {
    const modo = sfPerfilTlp.get()
    fijarModoTlpSuspensionFalsa(modo === "no-tocar" ? null : modo)
  },
  restaurar() {
    fijarModoTlpSuspensionFalsa(null)
  },
}
