// Fusión de lo que devuelve Google con lo que hay en el equipo, y cola de mutaciones pendientes.
// Puro y probado: aquí no se hace ninguna petición.
//
// **La regla de oro es que un fallo de Google no puede costar datos locales.** De ahí que la fusión
// sea aditiva por calendario: se sustituye lo que pertenece al calendario sincronizado y **no se
// toca nada más**. Una respuesta vacía —porque la red falló a medias, porque el token expiró, porque
// el calendario se desconectó— no puede vaciar la lista.

import type { EventoCalendario } from "../dominio/tipos.ts"
import { esLocal } from "./mapeo.ts"

export interface EntradaFusion {
  /** Eventos que Google ha devuelto en esta pasada. */
  remotos: EventoCalendario[]
  /** Ids remotos anunciados como `cancelled`. */
  eliminados: string[]
  /** Calendario al que pertenece esta pasada. */
  calendarioId: string
  /**
   * `true` en una sincronización COMPLETA (sin `syncToken`): lo que no venga en `remotos` ya no
   * existe. En una incremental es `false` y lo ausente simplemente no ha cambiado.
   */
  completa: boolean
}

export interface ResultadoFusion {
  eventos: EventoCalendario[]
  anadidos: number
  actualizados: number
  eliminados: number
}

/**
 * Une una respuesta de Google con la lista local.
 *
 * Dos invariantes:
 *
 * 1. **Lo local no se toca jamás.** Ni se borra ni se reescribe: no viene de Google y Google no
 *    tiene nada que decir sobre ello.
 * 2. **Una mutación local pendiente se conserva tal cual, con su `etag` de antes**, aunque allí haya
 *    cambiado o desaparecido. Aquí no se decide nada: al subirla, ese `etag` hace que Google la
 *    rechace y `sincronizacion.ts` resuelve el conflicto.
 */
export function fusionar(locales: EventoCalendario[], entrada: EntradaFusion): ResultadoFusion {
  const { remotos, eliminados, calendarioId, completa } = entrada

  const porRemoto = new Map<string, EventoCalendario>()
  for (const ev of locales) {
    if (ev.remotoId && ev.calendarioId === calendarioId) porRemoto.set(ev.remotoId, ev)
  }

  const eliminadosSet = new Set(eliminados)
  const remotosPorId = new Map(remotos.map((e) => [e.remotoId!, e]))

  let anadidos = 0
  let actualizados = 0
  let borrados = 0

  const salida: EventoCalendario[] = []

  for (const ev of locales) {
    // (1) Lo local pasa intacto.
    if (esLocal(ev) || ev.calendarioId !== calendarioId) {
      salida.push(ev)
      continue
    }

    const remotoId = ev.remotoId ?? ""
    const pendiente = ev.sincronizacion?.pendiente

    if (eliminadosSet.has(remotoId)) {
      // (2) Un borrado remoto no se aplica sobre una edición local pendiente.
      if (pendiente && pendiente !== "eliminar") salida.push(ev)
      else borrados++
      continue
    }

    const remoto = remotosPorId.get(remotoId)
    if (remoto) {
      if (pendiente) {
        salida.push(ev)
      } else {
        actualizados++
        // Se conserva el id local para no romper la selección de la UI.
        salida.push({ ...remoto, id: ev.id })
      }
      remotosPorId.delete(remotoId)
      continue
    }

    // No vino en esta respuesta.
    if (completa && !pendiente) {
      // En una pasada completa, lo ausente es que ya no existe. Con una mutación pendiente NO se
      // borra: seguramente sea nuestra propia creación, que allí todavía no existe.
      borrados++
      continue
    }
    salida.push(ev)
  }

  // Lo que queda en el mapa es nuevo.
  for (const nuevo of remotosPorId.values()) {
    anadidos++
    salida.push(nuevo)
  }

  return { eventos: salida, anadidos, actualizados, eliminados: borrados }
}

export interface Mutacion {
  evento: EventoCalendario
  tipo: "crear" | "editar" | "eliminar"
}

/** Cola de lo que falta por subir, en el orden de la lista. */
export function mutacionesPendientes(eventos: EventoCalendario[]): Mutacion[] {
  const cola: Mutacion[] = []
  for (const evento of eventos) {
    const tipo = evento.sincronizacion?.pendiente
    if (tipo) cola.push({ evento, tipo })
  }
  return cola
}

/**
 * Marca una mutación como subida: se limpia el pendiente y se anota la versión remota nueva.
 *
 * `enviado` es el evento tal como salió hacia Google. Si el de la lista ya es otro, el usuario lo
 * editó o borró con la petición en vuelo: eso sigue en cola, o la bajada siguiente lo pisaría.
 */
export function trasSubir(
  eventos: EventoCalendario[],
  id: string,
  remoto: { remotoId?: string; etag?: string; actualizadoEn?: string } | null,
  enviado?: EventoCalendario,
): EventoCalendario[] {
  const salida: EventoCalendario[] = []
  for (const ev of eventos) {
    if (ev.id !== id) {
      salida.push(ev)
      continue
    }
    // `null` = era un borrado y ya se fue de Google: ahora sí se puede quitar de aquí.
    if (remoto === null) continue
    const sincronizacion: EventoCalendario["sincronizacion"] = {
      etag: remoto.etag,
      actualizadoEn: remoto.actualizadoEn,
    }
    if (enviado !== undefined && ev !== enviado) {
      sincronizacion.pendiente = ev.sincronizacion?.pendiente === "eliminar" ? "eliminar" : "editar"
    }
    salida.push({ ...ev, remotoId: remoto.remotoId ?? ev.remotoId, sincronizacion })
  }
  return salida
}

/**
 * Gana Google: `remoto` (`null` = allí ya no existe) sustituye al evento, conservando su id local, y
 * `copia` guarda al lado lo que se había escrito aquí.
 */
export function ganaRemoto(
  eventos: EventoCalendario[],
  id: string,
  remoto: EventoCalendario | null,
  copia?: EventoCalendario,
): EventoCalendario[] {
  return eventos.flatMap((ev) => {
    if (ev.id !== id) return [ev]
    const salida = remoto ? [{ ...remoto, id }] : []
    return copia ? [...salida, copia] : salida
  })
}
