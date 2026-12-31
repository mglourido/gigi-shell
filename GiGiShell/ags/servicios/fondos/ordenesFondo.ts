import GLib from "gi://GLib"
import { execAsync } from "ags/process"
import { RAIZ_REPO } from "../../utilidades/rutas"

const WALLPAPER_SH = `${GLib.get_user_config_dir()}/hypr/scripts/wallpaper.sh`

let argumentosPendientes: string[] | null = null
let aplicacionEnCurso: Promise<void> | null = null

const alVaciar = new Set<() => void>()

export function aplicacionFondoEnCurso(): boolean {
  return aplicacionEnCurso !== null
}

export function alTerminarAplicacionFondo(actualizar: () => void): void {
  alVaciar.add(actualizar)
}

// Solo se retiene la última petición pendiente. Orion y el planificador
// comparten la cola para que un proceso anterior no publique sobre el nuevo.
export function ejecutarWallpaper(args: string[]): Promise<void> {
  argumentosPendientes = args
  if (aplicacionEnCurso !== null) return aplicacionEnCurso

  aplicacionEnCurso = Promise.resolve().then(async () => {
    try {
      while (argumentosPendientes !== null) {
        const argumentos = argumentosPendientes
        argumentosPendientes = null
        try {
          await execAsync([WALLPAPER_SH, ...argumentos])
        } catch (error) {
          console.error("[fondos] No se pudo aplicar el fondo:", error)
        }
      }
    } finally {
      aplicacionEnCurso = null
      for (const actualizar of alVaciar) actualizar()
    }
  })
  return aplicacionEnCurso
}

export function reevaluar(): Promise<void> {
  return ejecutarWallpaper(["--auto"])
}

export function moverPerfilFondo(mapa: ReadonlyMap<string, string>): void {
  try {
    execAsync(["python3", `${RAIZ_REPO}/transicion-fondo/perfil.py`, "mover", ...[...mapa].flat()])
      .catch(error => console.error("[fondos] No se pudo trasladar lo de «perfil»:", error))
  } catch (_) { /* sin python3 tampoco hay mapas */ }
}
