import { lanzarAnclado } from "../../../utilidades/lanzarAnclado"
import { registrarApp, type IdentidadApp } from "./historial"

// Punto único de lanzamiento de Orion: delega el anclaje al escritorio en
// `utilidades/lanzarAnclado.ts` y registra la actividad en el historial.

/**
 * Lanza `exec` (una línea de shell, como el `Exec` de un `.desktop`) anclando
 * sus ventanas al escritorio actual.
 *
 * `app` es la identidad para el historial de Inicio. Es opcional para que un
 * lanzamiento sin identidad conocida siga funcionando, pero los cuatro sitios
 * que abren apps la pasan: sin ella el lanzamiento no deja rastro.
 */
export function launchApp(exec: string, app?: IdentidadApp): void {
  const cmd = exec.trim()
  if (!cmd) return
  if (app) registrarApp("abierta", app, cmd)
  lanzarAnclado(cmd)
}
