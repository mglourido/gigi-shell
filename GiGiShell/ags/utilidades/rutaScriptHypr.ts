import GLib from "gi://GLib"

/** Hyprland publica el directorio de la configuración activa a sus procesos hijos. */
export function directorioHypr(): string {
  const activo = GLib.getenv("GIGISHELL_HYPR_DIR")
  return activo?.startsWith("/") ? activo.replace(/\/+$/, "") || "/" : `${GLib.get_user_config_dir()}/hypr`
}

export const rutaScriptHypr = (nombre: string) => `${directorioHypr().replace(/\/$/, "")}/scripts/${nombre}`
