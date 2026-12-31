import AstalHyprland from "gi://AstalHyprland"
import { findMediaClient } from "./mediaClient"
import { enfocarVentana } from "../ventanas/acciones"

export function enfocarVentanaReproductor(
  reproductor: Parameters<typeof findMediaClient>[0],
  antesDeEnfocar?: () => void,
): void {
  if (!reproductor) return
  const hypr = AstalHyprland.get_default()
  const cliente = findMediaClient(reproductor, hypr.get_clients?.() ?? [])
  if (!cliente?.address) return

  antesDeEnfocar?.()
  void enfocarVentana(String(cliente.address))
}
