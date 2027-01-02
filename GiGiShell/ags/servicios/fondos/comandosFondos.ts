// Comandos externos de fondos; el estado reactivo no conoce rutas ni argumentos de scripts.
import { execAsync } from "ags/process"
import { RAIZ_REPO } from "../../utilidades/rutas"
import { rutaScriptHypr } from "../../utilidades/rutaScriptHypr"
import { prioridadNormal } from "../../utilidades/prioridadNormal"

const WALLPAPER_SH = rutaScriptHypr("wallpaper.sh")

export function aplicarOrdenFondo(argumentos: string[]): Promise<string> {
  return execAsync(prioridadNormal([WALLPAPER_SH, ...argumentos]))
}

export function trasladarPerfilesDeFondo(rutas: Map<string, string>): Promise<string> {
  return execAsync([
    "python3", `${RAIZ_REPO}/transicion-fondo/perfil.py`, "mover", ...[...rutas].flat(),
  ])
}
