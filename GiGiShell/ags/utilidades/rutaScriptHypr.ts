import GLib from "gi://GLib"

/** Script de `hypr/scripts/` a través del enlace de la config del usuario (`bin/link.sh` lo crea en `~/.config`). */
export const rutaScriptHypr = (nombre: string) => `${GLib.get_user_config_dir()}/hypr/scripts/${nombre}`
