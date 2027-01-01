import GLib from "gi://GLib"

/** Ruta de un JSON de configuración del shell. */
export function rutaConfig(nombre: string): string {
  return `${GLib.get_user_config_dir()}/gigishell/${nombre}`
}
