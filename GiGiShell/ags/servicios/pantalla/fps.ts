// Tope de fps de las animaciones propias del shell.
//
// GTK no deja limitar su reloj de frames (ni API ni variable de entorno) y Hyprland no
// limita los frame callbacks de una capa, así que un «máximo de AGS» global no existe: una
// transición CSS de 200 ms corre a la tasa del monitor sí o sí. Lo que sí está en manos del
// shell son las animaciones que mueve él mismo (tick callbacks, temporizadores), y todas
// pasan por aquí: cada una declara su tope PROPIO —el que tiene sentido para ella— y
// `topeFps()` lo recorta con el techo que elige el usuario (Ajustes > Pantallas > Fluidez y
// juegos), uno normal y otro con un juego en foco. Regla del shell: ver «Animaciones» en
// `ags/CLAUDE.md`.
import { fpsAnimaciones, fpsAnimacionesJuego } from "../../modulos/ajustes/preferences"
import { clienteJuegoEnFoco } from "../juegos/registro"

/** El menor entre el tope propio de la animación y el techo del usuario vigente. */
export function topeFps(propio: number): number {
  const techo = clienteJuegoEnFoco.get() !== null ? fpsAnimacionesJuego.get() : fpsAnimaciones.get()
  return Math.min(propio, techo)
}

/** Avisa cuando el techo vigente puede haber cambiado; devuelve la baja. Para quien fija su
 * cadencia una vez (un temporizador) en vez de mirarla en cada frame. */
export function suscribirTopeFps(alCambiar: () => void): () => void {
  const bajas = [fpsAnimaciones, fpsAnimacionesJuego, clienteJuegoEnFoco].map((e) => e.subscribe(alCambiar))
  return () => bajas.forEach((baja) => baja())
}
