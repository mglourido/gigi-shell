import { evaluarHyprland } from "./ordenesHyprland"
import type { ModoDaltonismo } from "../../modulos/ajustes/accesibilidad/daltonismo"
import type { ModoOpacidadInactivas } from "../../modulos/ajustes/estado/preferencias"

export function aplicarOpacidadInactiva(modo: ModoOpacidadInactivas) {
  void evaluarHyprland(`GiGiShell and GiGiShell.opacidad_inactivas and GiGiShell.opacidad_inactivas("${modo}")`)
    .catch(error => console.error("[opacidad-inactivas] hyprctl eval falló:", error))
}

export function aplicarDaltonismo(modo: ModoDaltonismo) {
  void evaluarHyprland(`GiGiShell.daltonismo("${modo}")`)
    .catch(error => console.error("[accesibilidad] No se pudo aplicar la corrección de color:", error))
}
