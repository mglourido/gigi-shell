// Punto de entrada del buscador de Orion: registra los handlers y expone
// `resolveSearch`. Añadir un dominio de búsqueda nuevo es: crear `handlers/x.ts`
// implementando `SearchHandler` y añadirlo a `handlers`.
import type { SectionId } from "../state"
import { resolve, type ResolveResult } from "./engine"
import type { SearchHandler } from "./types"
import { appsHandler } from "./handlers/apps"
import { keybindsHandler } from "./handlers/keybinds"
import { ejecutablesHandler } from "./handlers/ejecutables"
import { rutasHandler } from "./handlers/rutas"
import { esConsultaRuta } from "../data/rutas.modelo"

const handlers: readonly SearchHandler[] = [ejecutablesHandler, keybindsHandler, appsHandler]
// Una ruta solo la responde el explorador: `~/doc.pdf` no es una búsqueda por
// extensión, y una app que casara por subsecuencia con `/usr/b` sería ruido.
const soloRutas: readonly SearchHandler[] = [rutasHandler]

export function resolveSearch(query: string, section: SectionId): ResolveResult {
  return resolve(esConsultaRuta(query) ? soloRutas : handlers, query, section)
}

export type { ResolveResult }
export type { SearchResult, SearchHandler, SearchContext } from "./types"
