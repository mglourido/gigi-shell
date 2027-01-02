import { removeUserRule, rulesFile, upsertUserRule } from "../rules/rulesStore.ts"
import { crearReglaAplicacion, idReglaAplicacion, type TipoReglaAplicacion } from "./reglasAplicacion.ts"

export function reglaAplicacionActiva(tipo: TipoReglaAplicacion, app: string): boolean {
  const id = idReglaAplicacion(tipo, app)
  return rulesFile.get().userRules.some((regla) =>
    regla.id === id && regla.enabled
    && (tipo === "bloqueo" ? !!regla.effects.suppress : !!regla.effects.muteAudio))
}

export function alternarReglaAplicacion(tipo: TipoReglaAplicacion, app: string): void {
  if (reglaAplicacionActiva(tipo, app)) removeUserRule(idReglaAplicacion(tipo, app))
  else upsertUserRule(crearReglaAplicacion(tipo, app))
}
