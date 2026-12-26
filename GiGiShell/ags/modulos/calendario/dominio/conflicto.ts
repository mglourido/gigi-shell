// Un evento cambiado a la vez aquí y en Google: gana la versión de Google y lo escrito aquí se
// conserva como un evento aparte. Puro.

import type { EventoCalendario } from "./tipos.ts"

/** ¿Se ven iguales? Compara lo que el usuario escribe, no los metadatos. */
export function mismoContenido(a: EventoCalendario, b: EventoCalendario): boolean {
  const visible = (e: EventoCalendario) => JSON.stringify([
    e.titulo.trim(), (e.descripcion ?? "").trim(), (e.ubicacion ?? "").trim(), e.todoElDia,
    e.inicio.fecha, e.todoElDia ? "" : e.inicio.hora,
    e.fin.fecha, e.todoElDia ? "" : e.fin.hora,
    e.color, e.aviso ?? null,
  ])
  return visible(a) === visible(b)
}

/** El evento como uno nuevo, pendiente de crear en Google. */
export function copiaDeConflicto(evento: EventoCalendario, id: string): EventoCalendario {
  return { ...evento, id, titulo: `${evento.titulo} (copia)`, remotoId: undefined, sincronizacion: { pendiente: "crear" } }
}
