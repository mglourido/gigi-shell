// Evento de ejemplo para los tests del calendario. No es un test.
import type { EventoCalendario } from "../../../../../ags/modulos/calendario/dominio/tipos.ts"

/** `inicio` y `fin` como "YYYY-MM-DD" (día completo) o "YYYY-MM-DD HH:MM". */
export function evento(id: string, inicio: string, fin = inicio, extra: Partial<EventoCalendario> = {}): EventoCalendario {
  const momento = (t: string) => {
    const [fecha, hora] = t.split(" ")
    return hora ? { fecha, hora } : { fecha }
  }
  return {
    id, titulo: id, inicio: momento(inicio), fin: momento(fin), todoElDia: !inicio.includes(" "),
    color: "purple", origen: "local", calendarioId: "local", permiso: "escritura", ...extra,
  }
}
