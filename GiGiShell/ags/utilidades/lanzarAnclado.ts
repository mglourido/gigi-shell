// utilidades/lanzarAnclado.ts
//
// Lanza una línea de shell anclando sus ventanas al escritorio actual. Es la primitiva de
// `launchApp` (Orion) y de `mostrarUbicacion` (Orion y la acción «Abrir ubicación» de las
// notificaciones): sin anclar, la ventana aparece donde estés al terminar de cargar, no donde
// la pediste. `lanzar-anclado.py` hace el `sh -c` y observa el socket de eventos de Hyprland
// (ver hypr/scripts/anclaje.py y docs/hyprland-modulos/ventanas/anclaje.md).
//
// El script se resuelve por la ruta canónica del symlink (~/.config/hypr), no por la del repo:
// es donde Hyprland lo tiene y donde lo busca todo lo demás. El anclaje lo gobierna
// `anclarVentanasRofi` en preferences.json, que lee el propio script en cada invocación: aquí no
// se consulta nada, para no tener dos lecturas del mismo ajuste que puedan discrepar.
//
// Si el script falta, `execAsync` lanza o rechaza y se cae al `sh -c` de siempre: degradar a
// "se abre sin anclar" es preferible a "no se abre".

import { execAsync } from "ags/process"
import { rutaScriptHypr } from "./rutaScriptHypr"
import { prioridadNormal } from "./prioridadNormal"

const LANZADOR = rutaScriptHypr("lanzar-anclado.py")

function sinAnclar(cmd: string): void {
  try {
    execAsync(prioridadNormal(["sh", "-c", cmd])).catch(() => {})
  } catch (_) {}
}

export function lanzarAnclado(exec: string): void {
  const cmd = exec.trim()
  if (!cmd) return
  try {
    execAsync(prioridadNormal([LANZADOR, cmd])).catch(() => sinAnclar(cmd))
  } catch (_) {
    sinAnclar(cmd)
  }
}
