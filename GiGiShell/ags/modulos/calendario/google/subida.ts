import { copiaDeConflicto, mismoContenido } from "../dominio/conflicto.ts"
import type { EventoCalendario } from "../dominio/tipos.ts"
import { generarId } from "../persistencia/repositorio.ts"
import { avisarConflicto } from "./avisoConflicto.ts"
import { actualizarEventoRemoto, crearEventoRemoto, eliminarEventoRemoto, obtenerEventoRemoto } from "./cliente.ts"
import { ganaRemoto, mutacionesPendientes, trasSubir, type Mutacion } from "./fusion.ts"
import { desdeGoogle, haciaGoogle, type CalendarioGoogle, type EventoGoogle } from "./mapeo.ts"

/** Un cambio sobre la lista, aplicado al acabar la subida sobre lo que haya entonces. */
type Cambio = (lista: EventoCalendario[]) => EventoCalendario[]

/** Para un borrado, que allí ya no esté es lo mismo que haberlo hecho. */
const yaNoEsta = (r: { ok: boolean; estado: number }) => r.ok || r.estado === 404 || r.estado === 410

/** Sin versión guardada no se escribe a ciegas: se trata como si Google hubiera rechazado la nuestra. */
const OTRA_VERSION = { ok: false, estado: 412, datos: null }

const quitar = (id: string): Cambio => (lista) => trasSubir(lista, id, null)

/** Google ha aceptado `enviado` y contesta `datos`. */
function confirmada(enviado: EventoCalendario, datos: Record<string, unknown>): Cambio {
  const remoto = {
    remotoId: typeof datos.id === "string" ? datos.id : enviado.remotoId,
    etag: typeof datos.etag === "string" ? datos.etag : undefined,
    actualizadoEn: typeof datos.updated === "string" ? datos.updated : undefined,
  }
  return (lista) => trasSubir(lista, enviado.id, remoto, enviado)
}

/**
 * El evento ya no está en Google como lo conocíamos (412, o borrado): **gana Google y lo escrito
 * aquí queda como copia**. Un borrado no se aplica sobre algo que allí ha cambiado.
 * `null` = no se ha podido saber; sigue en cola.
 */
async function resolverConflicto({ evento, tipo }: Mutacion, aviso?: number): Promise<Cambio | null> {
  const { calendarioId } = evento
  const remotoId = evento.remotoId!
  const actual = await obtenerEventoRemoto(calendarioId, remotoId)
  let remoto: EventoCalendario | null = null
  if (actual.ok && actual.datos) {
    const leido = desdeGoogle(actual.datos as EventoGoogle, calendarioId, evento.permiso, () => evento.id, aviso)
    if (leido.tipo === "ignorado") return null
    if (leido.tipo === "evento") remoto = leido.evento
  } else if (actual.estado !== 404 && actual.estado !== 410) {
    return null
  }

  // Allí ya está lo nuestro (se perdió la respuesta) o solo ha cambiado algo que aquí no se ve.
  if (remoto && mismoContenido(remoto, evento)) {
    if (tipo !== "eliminar") return confirmada(evento, actual.datos!)
    const r = await eliminarEventoRemoto(calendarioId, remotoId, remoto.sincronizacion?.etag)
    return yaNoEsta(r) ? quitar(evento.id) : null
  }

  if (tipo === "eliminar") {
    if (!remoto) return quitar(evento.id)
    return (lista) => {
      avisarConflicto(`«${evento.titulo}» cambió en Google y no se ha borrado. Bórralo de nuevo si sigues queriendo.`)
      return ganaRemoto(lista, evento.id, remoto)
    }
  }

  return (lista) => {
    // Se copia lo ÚLTIMO escrito aquí, no lo que salió. Si se ha borrado con la petición en vuelo,
    // lo decide la siguiente pasada.
    const local = lista.find((e) => e.id === evento.id)
    if (!local || local.sincronizacion?.pendiente === "eliminar") return lista
    const copia = copiaDeConflicto(local, generarId())
    avisarConflicto(remoto
      ? `«${local.titulo}» también se cambió en Google: se queda esa versión y la tuya se guarda como «${copia.titulo}».`
      : `«${local.titulo}» se borró en Google: lo que cambiaste se guarda como «${copia.titulo}».`)
    return ganaRemoto(lista, evento.id, remoto, copia)
  }
}

/** Devuelve los cambios aceptados para aplicarlos juntos sobre la lista actual. */
export async function subirPendientes(eventos: EventoCalendario[], calendarios: CalendarioGoogle[]): Promise<Cambio[]> {
  const cambios: Cambio[] = []

  for (const mutacion of mutacionesPendientes(eventos)) {
    const { evento, tipo } = mutacion
    if (evento.permiso !== "escritura") continue

    try {
      const { calendarioId, remotoId } = evento
      const etag = evento.sincronizacion?.etag
      const aviso = calendarios.find((c) => c.id === calendarioId)?.avisoPorDefecto
      let cambio: Cambio | null = null

      if (!remotoId) {
        if (tipo === "eliminar") {
          cambio = quitar(evento.id)
        } else {
          const r = await crearEventoRemoto(calendarioId, haciaGoogle(evento))
          if (r.ok && r.datos) cambio = confirmada(evento, r.datos)
        }
      } else if (tipo === "eliminar") {
        const r = etag ? await eliminarEventoRemoto(calendarioId, remotoId, etag) : OTRA_VERSION
        if (yaNoEsta(r)) cambio = quitar(evento.id)
        else if (r.estado === 412) cambio = await resolverConflicto(mutacion, aviso)
      } else {
        const r = etag
          ? await actualizarEventoRemoto(calendarioId, remotoId, haciaGoogle(evento), etag)
          : OTRA_VERSION
        if (r.ok && r.datos) cambio = confirmada(evento, r.datos)
        else if (r.estado === 404 || r.estado === 410 || r.estado === 412) cambio = await resolverConflicto(mutacion, aviso)
      }

      if (cambio) cambios.push(cambio)
    } catch (e) {
      console.warn(`[google-calendar] no se pudo subir ${evento.id}:`, e)
    }
  }

  return cambios
}
