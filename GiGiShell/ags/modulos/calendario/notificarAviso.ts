import { ejecutar } from "../../utilidades/ejecutar.ts"
import { esRuta, ORIGEN_RELOJ, SONIDO_ALARMA, SONIDO_AVISO, SONIDO_TEMPORIZADOR } from "../notificaciones/sonido/decision.ts"
import type { Alarma } from "./reloj/tipos.ts"

function avisar(app: string, titulo: string, cuerpo: string, sonido: string, opciones: string[]) {
  const pista = esRuta(sonido) ? "sound-file" : "sound-name"
  void ejecutar([
    "notify-send", "-a", app, ...opciones,
    "-h", `string:${pista}:${sonido}`,
    "-h", `string:x-gigishell-source:${ORIGEN_RELOJ}`,
    titulo, cuerpo,
  ]).catch((error) => console.warn(`[${app}] no se pudo notificar:`, error))
}

export function avisarAlarma(alarma: Alarma) {
  avisar("Reloj", alarma.etiqueta.trim() || "Alarma", alarma.hora,
    alarma.sonido ?? SONIDO_ALARMA, ["-u", "critical"])
}

export function avisarFinTemporizador() {
  avisar("Reloj", "Temporizador terminado", "", SONIDO_TEMPORIZADOR, ["-u", "critical"])
}

export function avisarEvento(titulo: string, cuerpo: string) {
  avisar("Calendario", titulo.trim() ? titulo : "(sin título)", cuerpo, SONIDO_AVISO, ["-i", "x-office-calendar"])
}
