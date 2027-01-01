import GLib from "gi://GLib"

/** Script de `hypr/scripts/` a través del enlace que `bin/link.sh` deja en `~/.config`. */
export const rutaScriptHypr = (nombre: string) => `${GLib.get_home_dir()}/.config/hypr/scripts/${nombre}`
