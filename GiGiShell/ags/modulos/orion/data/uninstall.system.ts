// Adaptador de los procesos y el script del sistema usados por la desinstalación de Orion.
import GLib from "gi://GLib"
import { execAsync } from "ags/process"
import { interpretarDeteccion, interpretarSalida, type Deteccion, type ResultadoDesinstalacion } from "./uninstall.parse"
import { rutaScriptHypr } from "../../../utilidades/rutaScriptHypr"
import { prioridadNormal } from "../../../utilidades/prioridadNormal"

// Por la ruta canónica del symlink (~/.config/hypr), no por la del repo.
const SCRIPT = rutaScriptHypr("desinstalar-app.sh")

export interface AppDesinstalable {
  appId: string
  /** Ruta del `.desktop`; cadena vacía si no se conoce. */
  desktopFile: string
  execRaw: string
  name: string
}

export type { Deteccion, ResultadoDesinstalacion } from "./uninstall.parse"

export function scriptDesinstaladorDisponible(): boolean {
  return GLib.file_test(SCRIPT, GLib.FileTest.IS_EXECUTABLE)
}

export function detectarMetodo(objetivo: AppDesinstalable): Promise<Deteccion> {
  return execAsync([
    SCRIPT, "detectar", objetivo.appId, objetivo.desktopFile, objetivo.execRaw, objetivo.name,
  ]).then(interpretarDeteccion, () => interpretarDeteccion(""))
}

export async function ejecutarDesinstalacion(objetivo: AppDesinstalable): Promise<ResultadoDesinstalacion> {
  try {
    const salida = await execAsync(prioridadNormal([
      SCRIPT, "desinstalar", objetivo.appId, objetivo.desktopFile, objetivo.execRaw, objetivo.name,
    ]))
    return interpretarSalida(salida)
  } catch { return "error" }
}

export function avisarScriptAusente(nombre: string): void {
  execAsync([
    "notify-send", "-h", "string:x-gigishell-source:system",
    "-h", "string:x-gigishell-event:desinstalar.falta-script", "-u", "critical",
    "-a", "Escritorio", `No se pudo desinstalar «${nombre}»`,
    "Falta hypr/scripts/desinstalar-app.sh: ejecuta bin/link.sh.",
  ]).catch(() => {})
}
