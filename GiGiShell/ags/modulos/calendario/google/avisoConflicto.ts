// El aviso de que algo cambió en los dos sitios a la vez. Lo dan la subida y el formulario.

import { execAsync } from "ags/process"

export function avisarConflicto(cuerpo: string): void {
  const fallo = (e: unknown) => console.warn("[google-calendar] no se pudo avisar del conflicto:", e)
  try {
    execAsync([
      "notify-send", "-a", "Calendario", "-i", "x-office-calendar",
      "-h", "string:x-gigishell-source:system",
      "-h", "string:x-gigishell-event:calendario.conflicto",
      "Cambios en Google Calendar", cuerpo,
    ]).catch(fallo)
  } catch (e) {
    fallo(e) // `execAsync` lanza síncrono si falta el binario
  }
}
