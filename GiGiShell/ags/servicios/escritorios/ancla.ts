import GLib from "gi://GLib"
import { crearFuenteArchivoJson } from "../sistema/fuenteArchivoJson"

/** Id del escritorio ancla (SUPER+SHIFT+S), o 0 si no hay. Lo escribe
 *  `hypr/gigishell/ancla-escritorio.lua` —dos enteros: ancla y vuelta— en el tmpfs de la sesión
 *  y AGS solo lo lee. Vive en un fichero y no en el compositor por la razón que da ese módulo:
 *  un `hyprctl reload` borraría la intención del usuario. */
export const idEscritorioAncla = crearFuenteArchivoJson({
  ruta: `${GLib.get_user_runtime_dir()}/gigishell-ancla-escritorio`,
  vacio: 0,
  // Un fichero truncado o a medias degrada a «sin ancla», igual que en el lado Lua.
  interpretar: (contenido) => {
    const id = Number(contenido.match(/^(\d+)/)?.[1])
    return id > 0 ? id : 0
  },
  etiqueta: "ancla-escritorio",
})
