import { execAsync } from "ags/process"
import { prioridadNormal } from "../../../utilidades/prioridadNormal"
import { localizarConfiguracionApp } from "./configuracionApps"

/** Abre el editor conocido de la app o enseña en kitty que no se encontró configuración. */
export function editarConfiguracionApp(execRaw: string, appId: string, execName: string): Promise<void> {
  const configuracion = localizarConfiguracionApp(execRaw, appId)
  const argv = configuracion
    ? ["xdg-open", configuracion]
    : ["kitty", "--", "bash", "-c", 'printf "No config para %s\\n" "$1"; sleep 3', "bash", execName]
  try {
    return execAsync(prioridadNormal(argv)).then(() => {}, () => {})
  } catch (_) {
    // execAsync puede lanzar de forma síncrona si falta kitty o xdg-open.
    return Promise.resolve()
  }
}
