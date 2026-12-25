// Lógica pura de los modos de pantalla (SIN GTK/GLib).
import { sanearBrillo, sanearTemperatura } from "./schedule.ts"

// Un modo es una regla horaria sin hora: los mismos dos canales, pero lo activa el usuario
// a mano. Mientras hay uno activo el horario no dispara nada (ver `service.ts`).
//   temp:       null = no toca la luz nocturna · 0 = la APAGA · >0 = la enciende a esos K
//   brightness: null = no toca el brillo       · 1..100 = %
export interface ModoPantalla {
  id: string
  nombre: string
  temp: number | null
  brightness: number | null
}

/** Saneado de lo que venga del JSON. Sin `id` único un modo no se podría activar ni editar. */
export function normalizarModos(raw: unknown): ModoPantalla[] {
  if (!Array.isArray(raw)) return []
  const vistos = new Set<string>()
  const modos: ModoPantalla[] = []
  for (const m of raw) {
    if (!m || typeof m.id !== "string" || !m.id || vistos.has(m.id)) continue
    if (typeof m.nombre !== "string" || !m.nombre.trim()) continue
    vistos.add(m.id)
    modos.push({
      id: m.id,
      nombre: m.nombre.trim(),
      temp: sanearTemperatura(m.temp),
      brightness: sanearBrillo(m.brightness),
    })
  }
  return modos
}
