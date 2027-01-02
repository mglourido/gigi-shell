import { execAsync } from "ags/process"
import { prioridadNormal } from "../../../utilidades/prioridadNormal"
import { localizarConfiguracionApp } from "./configuracionApps"

export type EjecutarComando = (argv: string[]) => Promise<unknown>

/** Construye el comando; el fallback imprime el nombre de app, no lo ejecuta. */
export function comandoAbrirConfiguracion(ruta: string | null, nombreEjecutable: string): string[] {
  return ruta
    ? ["xdg-open", ruta]
    : ["kitty", "--", "bash", "-c", 'printf "No config para %s\\n" "$1"; sleep 3', "bash", nombreEjecutable]
}

export function crearAbridorConfiguracionApp(
  localizar = localizarConfiguracionApp,
  ejecutar: EjecutarComando = (argv) => execAsync(prioridadNormal(argv)),
) {
  return (exec: string, appId: string, nombreEjecutable: string): void => {
    const ruta = localizar(exec, appId)
    void ejecutar(comandoAbrirConfiguracion(ruta, nombreEjecutable)).catch(() => {})
  }
}

export const abrirConfiguracionApp = crearAbridorConfiguracionApp()
