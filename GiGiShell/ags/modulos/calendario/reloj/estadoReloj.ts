import { createState } from "ags"
import { ticReloj } from "../../../servicios/sistema/reloj.ts"
import { hoyISO } from "../dominio/fechas.ts"
import { avisarAlarma } from "../notificarAviso.ts"
import { inicializarContadores } from "./contadores.ts"
import { revisarAlarmas, siguienteVencimiento, trasSonar } from "./planificadorAlarmas.ts"
import { cargarAlarmas, prepararGuardadoAlarmas } from "./repositorioAlarmas.ts"
import type { Alarma } from "./tipos.ts"

export {
  cancelarTemporizador, continuarTemporizador, cronometro, fijarDuracionTemporizador,
  iniciarCronometro, iniciarTemporizador, pausarCronometro, pausarTemporizador,
  reiniciarCronometro, restanteTemporizadorAhora, temporizador,
} from "./contadores.ts"

const [alarmas, establecerAlarmas] = createState<Alarma[]>(cargarAlarmas(Date.now()))
export { alarmas }
alarmas.subscribe(prepararGuardadoAlarmas(() => alarmas.get()))

let ultimaRevision = Date.now()
let desfaseHorario = new Date(ultimaRevision).getTimezoneOffset()
let proximaAlarma: number | null = null
let iniciado = false
/** Evita repetir una alarma al atrasar el reloj. Tocarla a mano la olvida: vuelve a poder sonar. */
const ocurrenciasAvisadas = new Map<string, Set<string>>()

function recalcularProximaAlarma() {
  proximaAlarma = siguienteVencimiento(alarmas.get(), ultimaRevision)?.cuando ?? null
}

function revisarAlarmasAhora() {
  const ahora = Date.now()
  const desfase = new Date(ahora).getTimezoneOffset()
  // El tic puede detectar el atraso externo hasta un minuto después del ajuste.
  if (ahora < ultimaRevision) {
    ultimaRevision = ahora - 60_000
    recalcularProximaAlarma()
  } else if (desfase !== desfaseHorario) {
    recalcularProximaAlarma()
  }
  desfaseHorario = desfase
  const desde = ultimaRevision
  ultimaRevision = ahora
  if (proximaAlarma === null || proximaAlarma > ahora) return

  const { suenan, perdidas } = revisarAlarmas(alarmas.get(), desde, ahora)
  for (const { alarma, cuando } of suenan) {
    const ocurrencia = `${hoyISO(new Date(cuando))} ${alarma.hora}`
    const avisadas = ocurrenciasAvisadas.get(alarma.id) ?? new Set<string>()
    if (avisadas.has(ocurrencia)) continue
    avisadas.add(ocurrencia)
    ocurrenciasAvisadas.set(alarma.id, avisadas)
    avisarAlarma(alarma)
  }
  if (perdidas.length > 0) {
    console.info(`[reloj] ${perdidas.length} alarma(s) vencida(s) sin sonar`)
  }

  const hechas = new Set([...suenan.map(({ alarma }) => alarma), ...perdidas]
    .filter((alarma) => alarma.tipo === "puntual").map((alarma) => alarma.id))
  if (hechas.size > 0) {
    establecerAlarmas(alarmas.get().map((alarma) => hechas.has(alarma.id) ? trasSonar(alarma) : alarma))
  } else {
    recalcularProximaAlarma()
  }
}

alarmas.subscribe(recalcularProximaAlarma)

export function generarIdAlarma(): string {
  return `al-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export function anadirAlarma(alarma: Alarma) {
  establecerAlarmas([...alarmas.get(), alarma])
}

export function actualizarAlarma(id: string, parche: Partial<Alarma>) {
  ocurrenciasAvisadas.delete(id)
  establecerAlarmas(alarmas.get().map((a) => (a.id === id ? ({ ...a, ...parche } as Alarma) : a)))
}

export function eliminarAlarma(id: string) {
  ocurrenciasAvisadas.delete(id)
  establecerAlarmas(alarmas.get().filter((a) => a.id !== id))
}

export function alternarAlarma(id: string) {
  ocurrenciasAvisadas.delete(id)
  establecerAlarmas(alarmas.get().map((a) => (a.id === id ? { ...a, activa: !a.activa } : a)))
}

/** Arranca las alarmas y los contadores de sesión. Idempotente. */
export function inicializarReloj() {
  if (iniciado) return
  iniciado = true
  inicializarContadores()
  recalcularProximaAlarma()
  revisarAlarmasAhora()
  ticReloj.subscribe(revisarAlarmasAhora)
}
