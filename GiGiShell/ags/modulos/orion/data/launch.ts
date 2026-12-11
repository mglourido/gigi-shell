import { lanzarAnclado } from "../../../utilidades/lanzarAnclado"
import { registrarApp, type IdentidadApp } from "./historial"

// Punto ÚNICO por el que Orion abre una app. Antes cada sitio (Apps, Inicio,
// buscador, panel derecho) hacía su propio `sh -c <exec>`, y por eso las apps
// abiertas desde Orion aparecían en el escritorio donde estuvieras al terminar
// de cargar en vez de en el que las lanzaste — al contrario que rofi, que sí
// ancla. El anclaje (y su caída al `sh -c` si falta el script) es la utilidad
// compartida `utilidades/lanzarAnclado.ts`; aquí se añade el historial.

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
