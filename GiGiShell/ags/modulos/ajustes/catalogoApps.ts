// Búsqueda e iconos de las aplicaciones que ofrecen varias secciones de Ajustes.
// Se conserva Gio.Icon.to_string() para que funcionen tanto iconos de tema como rutas.
import Gio from "gi://Gio"
import { getAppInfos } from "../../servicios/aplicaciones/catalogoInstaladas"
import { sanearComando } from "../../servicios/aplicaciones/appsInicioModelo"
import { esIconoUtilizable } from "../../servicios/aplicaciones/iconos"

export interface AppInstalada {
  /** Id del `.desktop`; solo se usa como clave del <For> del buscador. */
  id: string
  nombre: string
  comando: string
  icono: string
  /** Nombre + comando en minúsculas, para no rehacerlo en cada pulsación. */
  busqueda: string
}

/**
 * Catálogo ordenado por nombre. Sin apps sin comando utilizable: una entrada
 * que no se puede lanzar no puede añadirse al inicio, y ofrecerla sería una
 * fila que no hace nada al pulsarla.
 */
export function catalogoAppsInstaladas(): AppInstalada[] {
  const lista: AppInstalada[] = []
  for (const app of getAppInfos()) {
    const comando = sanearComando(app.get_commandline() ?? "")
    if (!comando) continue
    const nombre = app.get_name() ?? ""
    if (!nombre) continue
    lista.push({
      id: app.get_id() ?? nombre,
      nombre,
      comando,
      icono: app.get_icon()?.to_string() ?? "",
      busqueda: `${nombre} ${comando}`.toLowerCase(),
    })
  }
  lista.sort((a, b) => a.nombre.localeCompare(b.nombre))
  return lista
}

/**
 * Filtra por todos los términos de la consulta, no por la cadena entera: así
 * "code vis" encuentra "Visual Studio Code" igual que "vis code".
 */
export function filtrarAppsInstaladas(
  catalogo: readonly AppInstalada[],
  consulta: string,
  maximo: number,
): AppInstalada[] {
  const terminos = consulta.toLowerCase().split(/\s+/).filter(Boolean)
  if (terminos.length === 0) return catalogo.slice(0, maximo)
  const encontradas: AppInstalada[] = []
  for (const app of catalogo) {
    if (!terminos.every((termino) => app.busqueda.includes(termino))) continue
    encontradas.push(app)
    if (encontradas.length >= maximo) break
  }
  return encontradas
}

/**
 * `Gio.Icon` a partir de lo guardado, o `null` si la cadena ya no resuelve.
 *
 * El `esIconoUtilizable` no sobra: `Gio.Icon.new_for_string()` acepta felizmente una ruta
 * absoluta a un fichero que no existe, y de ahí sale un hueco vacío en la lista **más un
 * aviso de GTK por cada vez que se pinta** («Failed to load icon …: No existe el fichero»).
 * No es hipotético: `hp-uiscan.desktop` (HPLIP) trae `Icon=/usr/share/icons/Humanity/devices/
 * 48/printer.svg`, una ruta del tema de iconos de Ubuntu que en Arch no está instalado.
 * Devolviendo `null` el llamante pinta su glifo genérico y GTK no llega a abrir nada.
 */
export function iconoDesdeCadena(cadena: string): Gio.Icon | null {
  if (!cadena) return null
  try {
    const icono = Gio.Icon.new_for_string(cadena)
    return esIconoUtilizable(icono) ? icono : null
  } catch (_) {
    return null
  }
}
