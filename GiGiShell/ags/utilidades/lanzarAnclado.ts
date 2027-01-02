// utilidades/lanzarAnclado.ts
//
// Lanza una línea de shell y ancla sus ventanas al escritorio actual mediante
// `lanzar-anclado.py`. El helper resuelve el script desde la configuración activa
// de Hyprland y consulta allí la preferencia de anclaje. Si falla, lanza sin anclar.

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
