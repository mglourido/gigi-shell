import AstalHyprland from "gi://AstalHyprland"

import { setSettingsPanelVisible } from "../../estado/shell"

let iniciado = false

/** Cierra la ventana de ajustes cuando se cambia de escritorio.
 *
 * Es una superficie layer-shell en la capa OVERLAY anclada a los cuatro bordes:
 * NO pertenece a ningún escritorio, así que al cambiar de workspace se queda
 * tapando por completo el escritorio nuevo. Los paneles de la barra sí se cierran
 * solos al salir el ratón (`panelAutoClose`), pero esta no tiene ese gesto:
 * se cierra con Escape o con el clic en el backdrop.
 *
 * Se escuchan las dos señales a propósito: `notify::focused-workspace` no salta al
 * cambiar de monitor enfocado teniendo el mismo workspace activo en cada uno, y el
 * evento crudo cubre `focusedmon` además de las dos variantes de `workspace`.
 * Cerrar dos veces es idempotente, así que el solape no molesta.
 */
export function iniciarCierreAjustesAlCambiarEscritorio(): void {
  if (iniciado) return
  iniciado = true
  const hypr = AstalHyprland.get_default()

  const cerrar = () => setSettingsPanelVisible(false)

  hypr.connect("event", (_origen: unknown, nombre: string) => {
    if (nombre === "workspace" || nombre === "workspacev2" || nombre === "focusedmon") cerrar()
  })
  hypr.connect("notify::focused-workspace", cerrar)
}
