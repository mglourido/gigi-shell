import { ejecutar } from "../../../utilidades/ejecutar"
import { nombresDeScopes } from "./scopesApps"

export function listarScopesDeSesion() {
  return ejecutar(["systemctl", "--user", "list-units", "--type=scope", "--no-legend", "--plain", "--no-pager"])
}

export async function leerAppsConScope(): Promise<string[]> {
  try { return nombresDeScopes(await listarScopesDeSesion()) }
  catch { return [] }
}
