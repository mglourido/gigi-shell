// modulos/notificaciones/rules/conditions.ts
// Adaptador de las condiciones dinámicas a servicios del sistema. Las condiciones se DEFINEN en
// `rules/condiciones/` (puras, con test); aquí solo se inyectan interfaces sencillas y se expone
// la API que usa la ingesta.
import type { StoredNotification } from "../store.ts"
import { condicion } from "./condiciones/index.ts"
import type { ServiciosCondicion } from "./condiciones/tipos.ts"
import { leerDatosBateria, observarBateria } from "../../../servicios/energia/fuenteBateria"

const servicios: ServiciosCondicion = {
  bateria: () => ({
    leerPorcentaje: () => leerDatosBateria()?.fraccion ?? 0,
    observarPorcentaje: (alCambiar) => observarBateria(["notify::percentage"], alCambiar),
  }),
}

export interface ConditionProvider {
  name: string
  watch(notif: StoredNotification, resolve: () => void): () => void // returns disposer
}

export function getCondition(name: string): ConditionProvider | undefined {
  const definicion = condicion(name)
  if (!definicion) return undefined
  return {
    name,
    watch: (notif, resolve) => definicion.vigilar(notif, resolve, servicios),
  }
}
