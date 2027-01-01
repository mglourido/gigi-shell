// Rutas de configuración que el usuario ha elegido por servicio. El mismo JSON lo lee y escribe el
// instalador (`bin/rutas-guardadas.sh`). Aquí solo se guarda la ruta: no se mueve ningún fichero.
import GLib from "gi://GLib"
import { leerObjetoOApartar } from "../../utilidades/apartarRoto"
import { rutaConfig } from "../almacenamiento/rutas"
import {
  FICHERO_SERVICIO, directoriosPorDefecto, interpretarRutas, normalizarRuta, type ServicioRuta,
} from "./rutasServiciosDatos"

const FICHERO = rutaConfig("rutas-servicios.json")

export type EstadoRuta = { estado: "encontrado" | "ausente" | "sin-comprobar"; fichero: string }

/** La ruta elegida o "" si se detecta. Lee el disco cada vez: se usa poco y así no hay que recargar. */
export function rutaGuardada(servicio: ServicioRuta): string {
  try {
    const [, contenido] = GLib.file_get_contents(FICHERO)
    return interpretarRutas(new TextDecoder().decode(contenido))[servicio] ?? ""
  } catch (_) {
    return ""  // sin fichero o ilegible: se detecta
  }
}

/** `texto` vacío vuelve a la detección. `false` si no es una ruta absoluta o no se pudo escribir. */
export function guardarRuta(servicio: ServicioRuta, texto: string): boolean {
  const ruta = normalizarRuta(texto)
  if (ruta === null) return false
  const datos = leerObjetoOApartar(FICHERO)
  if (!datos) return false
  if (ruta) datos[servicio] = ruta
  else delete datos[servicio]
  try {
    GLib.mkdir_with_parents(GLib.path_get_dirname(FICHERO), 0o700)
    GLib.file_set_contents(FICHERO, `${JSON.stringify(datos, null, 2)}\n`)
    return true
  } catch (e) {
    console.error("[rutas] no se pudo guardar:", e)
    return false
  }
}

/** ¿Está el fichero de GiGiShell donde se va a buscar? */
export function estadoRuta(servicio: ServicioRuta): EstadoRuta {
  const guardada = rutaGuardada(servicio)
  const directorios = guardada ? [guardada] : directoriosPorDefecto(servicio, GLib.get_system_config_dirs())
  if (servicio === "sudoers") return { estado: "sin-comprobar", fichero: directorios[0] }
  const candidatos = directorios.map((d) => `${d.replace(/\/+$/, "")}/${FICHERO_SERVICIO[servicio]}`)
  const visto = candidatos.find((f) => GLib.file_test(f, GLib.FileTest.IS_REGULAR))
  return visto ? { estado: "encontrado", fichero: visto } : { estado: "ausente", fichero: candidatos[0] ?? "" }
}
