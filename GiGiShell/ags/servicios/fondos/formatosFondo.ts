// servicios/fondos/formatosFondo.ts
//
// Qué ficheros son fondos y dónde están los vídeos. La lista NO vive aquí: sale de
// `hypr/scripts/lib/formatos-fondo.json`, la misma que leen `wallpaper.sh` y el selector
// (`formatos_fondo.py`). Con una copia en cada lenguaje, un vídeo podía salir en Orion y no en el
// sorteo, sin error. Se lee una vez al cargar el módulo (unos bytes).

import GLib from "gi://GLib"
import { RAIZ_REPO } from "../../utilidades/rutas"

const RESPALDO = { imagen: [".jpg", ".jpeg", ".png", ".webp"], video: [] as string[], subcarpetaVideos: "Fondos" }

function cargar(): typeof RESPALDO {
  try {
    const [ok, bytes] = GLib.file_get_contents(`${RAIZ_REPO}/hypr/scripts/lib/formatos-fondo.json`)
    if (!ok) return RESPALDO
    const datos = JSON.parse(new TextDecoder().decode(bytes))
    const lista = (v: unknown, def: string[]) =>
      Array.isArray(v) ? v.filter((e): e is string => typeof e === "string").map(e => e.toLowerCase()) : def
    return {
      imagen: lista(datos?.imagen, RESPALDO.imagen),
      video: lista(datos?.video, RESPALDO.video),
      subcarpetaVideos: typeof datos?.subcarpetaVideos === "string" ? datos.subcarpetaVideos : RESPALDO.subcarpetaVideos,
    }
  } catch (_) {
    return RESPALDO   // sin la lista, las imágenes siguen funcionando como siempre
  }
}

const FORMATOS = cargar()
export const EXT_IMAGEN: readonly string[] = FORMATOS.imagen
export const EXT_VIDEO: readonly string[] = FORMATOS.video

/** `<carpeta de vídeos de XDG>/Fondos`: fuera del repo de imágenes, los vídeos pesan cientos de MB. */
export const DIR_FONDOS_VIDEO = `${
  GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_VIDEOS) ?? `${GLib.get_home_dir()}/Videos`
}/${FORMATOS.subcarpetaVideos}`

export function esVideo(ruta: string): boolean {
  const r = ruta.toLowerCase()
  return EXT_VIDEO.some(e => r.endsWith(e))
}
