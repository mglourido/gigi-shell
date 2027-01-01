import { ticReloj } from "../../servicios/sistema/reloj.ts"
import type { EventoCalendario } from "./dominio/tipos.ts"
import { avisosQueVencen, siguienteAviso, textoAviso } from "./dominio/avisos.ts"
import { eventos } from "./estado.ts"
import { avisarEvento } from "./notificarAviso.ts"

let ultimaRevision = Date.now()
let desfaseHorario = new Date(ultimaRevision).getTimezoneOffset()
let listaVista: EventoCalendario[] = eventos.get()
let proximoAviso: number | null = null
let iniciado = false
const avisados = new Set<string>()

function revisar(lista: EventoCalendario[], ahora: number) {
  // Una excepción aquí cortaría a los demás suscriptores de `ticReloj` y se repetiría cada minuto.
  try {
    for (const evento of avisosQueVencen(lista, ultimaRevision, ahora)) {
      const clave = JSON.stringify([evento.id, evento.inicio.fecha, evento.todoElDia ? null : evento.inicio.hora, evento.aviso])
      if (avisados.has(clave)) continue
      avisados.add(clave)
      avisarEvento(evento.titulo, textoAviso(evento, ahora))
    }
  } catch (error) {
    console.warn("[calendario-avisos] revisión fallida:", error)
  }
  ultimaRevision = ahora
}

function recalcular() {
  proximoAviso = siguienteAviso(eventos.get(), ultimaRevision)
}

function detectarCambioHorario(ahora: number) {
  const desfase = new Date(ahora).getTimezoneOffset()
  const retroceso = ahora < ultimaRevision
  if (retroceso) ultimaRevision = ahora - 60_000
  if (retroceso || desfase !== desfaseHorario) recalcular()
  desfaseHorario = desfase
}

function alTic() {
  const ahora = Date.now()
  detectarCambioHorario(ahora)
  if (proximoAviso === null || proximoAviso > ahora) {
    ultimaRevision = ahora
    return
  }
  revisar(eventos.get(), ahora)
  recalcular()
}

function alCambiarEventos() {
  // Agota los avisos ya programados con la lista anterior. Los nuevos cuentan a partir de ahora.
  const ahora = Date.now()
  detectarCambioHorario(ahora)
  revisar(listaVista, ahora)
  listaVista = eventos.get()
  recalcular()
}

/** Arranca el planificador de avisos de eventos. */
export function inicializarAvisosCalendario() {
  if (iniciado) return
  iniciado = true
  ultimaRevision = Date.now()
  desfaseHorario = new Date(ultimaRevision).getTimezoneOffset()
  listaVista = eventos.get()
  recalcular()
  eventos.subscribe(alCambiarEventos)
  ticReloj.subscribe(alTic)
}
