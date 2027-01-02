import { hoyISO, sumarDias } from "../dominio/fechas.ts"
import type { EventoCalendario } from "../dominio/tipos.ts"
import { listarEventos } from "./cliente.ts"
import { desdeGoogle, type CalendarioGoogle, type EventoGoogle } from "./mapeo.ts"

export interface DescargaCalendario {
  remotos: EventoCalendario[]
  eliminados: string[]
  completa: boolean
  parcial: boolean
  token?: string
}

const DIAS_ATRAS = 90
const MAX_PAGINAS = 40

/** Solo entrega resultados tras recibir la última página. */
export async function descargarCalendario(
  calendario: CalendarioGoogle,
  syncToken: string | undefined,
  eventos: EventoCalendario[],
): Promise<DescargaCalendario | null> {
  const idsConocidos = new Map<string, string>()
  for (const evento of eventos) {
    if (evento.remotoId && evento.calendarioId === calendario.id) idsConocidos.set(evento.remotoId, evento.id)
  }

  const remotos: EventoCalendario[] = []
  const eliminados: string[] = []
  const timeMin = `${sumarDias(hoyISO(), -DIAS_ATRAS)}T00:00:00Z`
  const paginasVistas = new Set<string>()
  let pageToken: string | undefined
  let parcial = false

  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    const respuesta = await listarEventos(calendario.id, { syncToken, pageToken, timeMin })
    if (respuesta.syncTokenCaducado && syncToken) return descargarCalendario(calendario, undefined, eventos)
    if (!respuesta.ok || !respuesta.datos) return null

    for (const crudo of respuesta.datos.items ?? []) {
      const resultado = desdeGoogle(crudo as EventoGoogle, calendario.id, calendario.permiso,
        (id) => idsConocidos.get(id), calendario.avisoPorDefecto)
      if (resultado.tipo === "evento") remotos.push(resultado.evento)
      else if (resultado.tipo === "eliminado") eliminados.push(resultado.remotoId)
      else parcial = true
    }

    pageToken = respuesta.datos.nextPageToken
    // Un evento ilegible no cuenta como borrado ni debe quedarse detrás del cursor.
    if (!pageToken) return {
      remotos, eliminados, parcial,
      completa: !syncToken && !parcial,
      token: parcial ? syncToken : respuesta.datos.nextSyncToken,
    }
    if (paginasVistas.has(pageToken)) return null
    paginasVistas.add(pageToken)
  }

  return null
}
