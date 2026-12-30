import AstalHyprland from "gi://AstalHyprland"
import { PANTALLA_COMPLETA_REAL } from "../juegos/deteccion"

export function leerClaseVentanaEnfocada(): string | null {
  return AstalHyprland.get_default().focusedClient?.class ?? null
}

export function leerClaseVentanaCompletaOEnfocada(): string | null {
  const hyprland = AstalHyprland.get_default()
  // Hyprland distingue una ventana maximizada (1) de una en pantalla completa (2).
  const clientes = hyprland.get_clients?.() ?? []
  const completa = clientes.find((cliente) => (cliente.fullscreen ?? 0) >= PANTALLA_COMPLETA_REAL)
  return (completa ?? hyprland.focusedClient)?.class ?? null
}
