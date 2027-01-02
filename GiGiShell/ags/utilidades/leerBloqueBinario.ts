import type Gio from "gi://Gio"

/** Pide más bytes hasta tener un bloque entero disponible; EOF y errores se entregan al llamador. */
export function esperarBytesBinarios(
  entrada: Gio.BufferedInputStream,
  cantidad: number,
  prioridad: number,
  cancelable: Gio.Cancellable,
  eventos: { alDisponible: () => void; alFin: () => void; alError: (error: unknown) => void },
): void {
  if (cancelable.is_cancelled()) return
  const falta = cantidad - entrada.get_available()
  if (falta > 0) {
    try {
      entrada.fill_async(falta, prioridad, cancelable, (_fuente, resultado) => {
        try {
          if (entrada.fill_finish(resultado) > 0) esperarBytesBinarios(entrada, cantidad, prioridad, cancelable, eventos)
          else eventos.alFin()
        } catch (error) { eventos.alError(error) }
      })
    } catch (error) { eventos.alError(error) }
    return
  }
  eventos.alDisponible()
}
