import { execAsync } from "ags/process"
import AstalHyprland from "gi://AstalHyprland"
import { findMediaClient } from "./mediaClient"

export function enfocarVentanaReproductor(reproductor: Parameters<typeof findMediaClient>[0]): void {
  const hypr = AstalHyprland.get_default()
  const cliente = findMediaClient(reproductor, hypr.get_clients?.() ?? [])
  if (!cliente?.address) return

  const direccion = String(cliente.address)
  const normalizada = direccion.startsWith("0x") ? direccion : `0x${direccion}`
  void execAsync(["hyprctl", "dispatch", `hl.dsp.focus({window='address:${normalizada}'})`]).catch(() => {})
}
