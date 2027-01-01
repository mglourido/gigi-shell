// Temporizador y cronómetro: lógica pura. Ninguna de estas funciones cuenta ticks.
//
// Las marcas pertenecen al reloj de tiempo transcurrido. La frecuencia de repintado puede
// variar con la visibilidad y la carga sin alterar la medida.

import type { Cronometro, Temporizador } from "./tipos.ts"

// ── Temporizador ─────────────────────────────────────────────────────────────

export function iniciarTemporizador(t: Temporizador, ahoraMs: number): Temporizador {
  const duracion = t.duracionMs > 0 ? t.duracionMs : 0
  if (duracion === 0) return t
  return { ...t, estado: "corriendo", venceEn: ahoraMs + duracion, restanteMs: duracion }
}

export function pausarTemporizador(t: Temporizador, ahoraMs: number): Temporizador {
  if (t.estado !== "corriendo") return t
  return { ...t, estado: "pausado", restanteMs: restanteTemporizador(t, ahoraMs), venceEn: null }
}

export function continuarTemporizador(t: Temporizador, ahoraMs: number): Temporizador {
  if (t.estado !== "pausado") return t
  return { ...t, estado: "corriendo", venceEn: ahoraMs + t.restanteMs }
}

export function cancelarTemporizador(t: Temporizador): Temporizador {
  return { ...t, estado: "parado", venceEn: null, restanteMs: t.duracionMs }
}

/** Milisegundos que faltan. Nunca negativo: vencido es 0. */
export function restanteTemporizador(t: Temporizador, ahoraMs: number): number {
  if (t.estado === "corriendo" && t.venceEn !== null) return Math.max(0, t.venceEn - ahoraMs)
  if (t.estado === "pausado") return Math.max(0, t.restanteMs)
  return Math.max(0, t.duracionMs)
}

export function haVencido(t: Temporizador, ahoraMs: number): boolean {
  return t.estado === "corriendo" && t.venceEn !== null && ahoraMs >= t.venceEn
}

/** Ajusta la duración configurada. Con el temporizador parado también mueve lo que se muestra. */
export function fijarDuracion(t: Temporizador, duracionMs: number): Temporizador {
  const duracion = Math.max(0, Math.round(duracionMs))
  if (t.estado === "corriendo") return { ...t, duracionMs: duracion }
  return { ...t, duracionMs: duracion, restanteMs: duracion }
}

// ── Cronómetro ───────────────────────────────────────────────────────────────

export function iniciarCronometro(c: Cronometro, ahoraMs: number): Cronometro {
  if (c.estado === "corriendo") return c
  return { estado: "corriendo", desde: ahoraMs, acumuladoMs: c.acumuladoMs }
}

export function pausarCronometro(c: Cronometro, ahoraMs: number): Cronometro {
  if (c.estado !== "corriendo") return c
  return { estado: "pausado", desde: null, acumuladoMs: transcurrido(c, ahoraMs) }
}

export function reiniciarCronometro(): Cronometro {
  return { estado: "parado", desde: null, acumuladoMs: 0 }
}

/** Milisegundos medidos, sumando el tramo en curso si lo hay. */
export function transcurrido(c: Cronometro, ahoraMs: number): number {
  if (c.estado === "corriendo" && c.desde !== null) {
    return c.acumuladoMs + Math.max(0, ahoraMs - c.desde)
  }
  return c.acumuladoMs
}

// ── Formato ──────────────────────────────────────────────────────────────────

/** `MM:SS`, o `H:MM:SS` a partir de una hora. Se redondea hacia arriba: un temporizador nunca
 *  debe enseñar 0:00 mientras todavía queda algo. */
export function formatearRestante(ms: number): string {
  return formatearSegundos(Math.ceil(Math.max(0, ms) / 1000))
}

/** `MM:SS.d` (décimas), o `H:MM:SS.d`. El cronómetro sí redondea hacia abajo: mide lo transcurrido. */
export function formatearCronometro(ms: number): string {
  const total = Math.max(0, ms)
  const decimas = Math.floor((total % 1000) / 100)
  return `${formatearCronometroCorto(total)}.${decimas}`
}

/** Formato del cronómetro en la barra, redondeado hacia abajo a segundos. */
export function formatearCronometroCorto(ms: number): string {
  return formatearSegundos(Math.floor(Math.max(0, ms) / 1000))
}

function formatearSegundos(total: number): string {
  const horas = Math.floor(total / 3600)
  const minutos = Math.floor((total % 3600) / 60)
  const segundos = total % 60
  const dd = (n: number) => String(n).padStart(2, "0")
  return horas > 0 ? `${horas}:${dd(minutos)}:${dd(segundos)}` : `${dd(minutos)}:${dd(segundos)}`
}
