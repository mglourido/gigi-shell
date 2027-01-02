import GLib from "gi://GLib"

const unir = (base: string, ruta: string) => ruta ? `${base.replace(/\/$/, "")}/${ruta.replace(/^\/+/, "")}` : base

/** Ruta bajo el directorio XDG de configuración del usuario. */
export function rutaXdgConfig(ruta: string): string {
  return unir(GLib.get_user_config_dir(), ruta)
}

/** Ruta bajo el directorio XDG de caché del usuario. */
export function rutaCache(ruta: string): string {
  return unir(GLib.get_user_cache_dir(), ruta)
}

/** Ruta bajo el directorio XDG de datos del usuario. */
export function rutaDatos(ruta: string): string {
  return unir(GLib.get_user_data_dir(), ruta)
}

/** Ruta bajo `$XDG_RUNTIME_DIR` con el respaldo que usa GLib. */
export function rutaRuntime(ruta: string): string {
  const raiz = GLib.getenv("XDG_RUNTIME_DIR") || GLib.get_user_runtime_dir()
  return unir(raiz, ruta)
}

/** Ruta de un JSON de configuración del shell. */
export function rutaConfig(nombre: string): string {
  return rutaXdgConfig(`gigishell/${nombre}`)
}
