// Handler de búsqueda por defecto de Inicio: fuzzy-match sobre nombre, exec,
// id y descripción de cada `.desktop` (algoritmo de subsecuencia estilo
// rofi/fzf), con pesos distintos por campo.

import type Gio from "gi://Gio"
import { MAX_RESULTADOS } from "../engine"
import type { HandlerMatch, SearchHandler, SearchResult } from "../types"
import { launchApp } from "../../data/launch"
import { getAppInfos } from "../../../../servicios/aplicaciones/catalogoInstaladas"
import { separarConsulta } from "../../data/ejecutables.modelo"
import { fuzzy } from "../fuzzy"

const PESO_NOMBRE = 1.5

// Score an app against a query across multiple fields with field weights
function scoreApp(app: Gio.AppInfo, q: string): number {
  const name = app.get_name() ?? ""
  const exec = app.get_executable() ?? ""
  const desc = app.get_description() ?? ""
  const id   = (app.get_id() ?? "").replace(/\.desktop$/, "")

  const ns = fuzzy(name, q)
  if (ns !== null) return ns * PESO_NOMBRE   // name is the strongest signal

  const es = fuzzy(exec, q)
  if (es !== null) return es * 1.2   // exec second

  const is = fuzzy(id, q)
  if (is !== null) return is * 1.0

  const ds = fuzzy(desc, q)
  if (ds !== null) return ds * 0.6   // description last

  return 0
}

// Materializa un `Gio.AppInfo` ya puntuado en una fila de resultados. Solo se
// llama para las 9 mejores del ganador, así el coste (icono, commandline) no se
// paga por app ni por el handler perdedor.
function crearResultado(a: Gio.AppInfo): SearchResult {
  return {
    id: a.get_id() ?? a.get_name() ?? Math.random().toString(),
    title: a.get_name() ?? "",
    subtitle: a.get_description() ?? undefined,
    icon: a.get_icon(),
    meta: {
      exec: a.get_commandline() ?? "",
      appId: a.get_id() ?? "",
      execName: a.get_executable() ?? "",
      // Lo consume el panel derecho para saber qué paquete posee la app.
      desktopFile: (a as any).get_filename?.() ?? "",
    },
    action: () => {
      const cmd = (a.get_commandline() ?? "").replace(/%[fFuUdDnNickvmb]/g, "").trim()
      if (cmd) launchApp(cmd, {
        id: a.get_id() ?? a.get_executable() ?? "",
        nombre: a.get_name() ?? "",
        icono: a.get_icon()?.to_string() ?? "",
      })
    },
  }
}

export const appsHandler: SearchHandler = {
  id: "apps",
  defaultFor: ["inicio"],
  inlineFor: [],

  // Una sola pasada: puntúa las apps, guarda el orden y deja `build` listo para
  // materializar solo el top N si este handler entra en la mezcla. Con una sola
  // letra busca igual (es un lanzador): baja la confianza, no los resultados.
  match(query: string): HandlerMatch {
    // "minecraft.jar" busca también apps que se llamen "minecraft": la
    // extensión es para el handler de ficheros, no parte del nombre. Pero no se
    // puede DESCARTAR la consulta entera: como cualquier ".algo" cuenta ya como
    // extensión, "org.gnome" o "node.js" también llegan aquí partidos, y son
    // nombres de app. Se puntúa con las dos y gana la mejor. Con solo ".pdf" no
    // hay nada que comparar y no se lista el catálogo.
    const consultaFichero = separarConsulta(query)
    const q = query.trim().toLowerCase()
    const base = consultaFichero?.base.toLowerCase() ?? ""
    if (consultaFichero && !base) return { score: 0, build: () => [] }
    const puntuar = (a: Gio.AppInfo) =>
      base ? Math.max(scoreApp(a, q), scoreApp(a, base)) : scoreApp(a, q)

    const ranked = getAppInfos()
      .map(a => ({ a, s: puntuar(a) }))
      .filter(({ s }) => s > 0)
      .sort((x, y) => y.s - x.s)

    const corta = (base || q).length < 2
    const score = ranked.length > 0 ? (corta ? 0.05 : 0.75) : (corta ? 0 : 0.10)

    // Compiten por parecido con los ficheros (ver `FilaPuntuada`): la
    // similitud se lleva a la escala de `fuzzy()` deshaciendo el peso del
    // nombre, así una app y un fichero que se llamen igual empatan, y una app
    // que solo casa por su descripción queda por debajo.
    return {
      score,
      filas: ranked.slice(0, MAX_RESULTADOS).map(({ a, s }) => ({
        similitud: s / PESO_NOMBRE,
        crear: () => crearResultado(a),
      })),
    }
  },
}
