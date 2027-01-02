/** Mantiene una estimación a partir de la última hora local leída correctamente. */
export function crearHoraRespaldo() {
  let segundosBase: number | null = null
  let instanteBase: number | null = null
  let ultimaEstimacion = 0
  let sinTiempo = false

  return {
    avanzar(ms: number) {
      if (sinTiempo && segundosBase !== null) {
        ultimaEstimacion = (ultimaEstimacion + Math.floor(ms / 1000)) % 86400
      }
    },
    leer(
      leerHora: () => { hora: number; minuto: number; segundo: number; texto: string },
      leerTiempo: () => number,
      formato: string,
      mostrarSegundos: boolean,
    ): { texto: string; respaldo: boolean; segundosDia: number | null } {
      let instante: number | null = null
      try {
        const valor = leerTiempo()
        if (Number.isFinite(valor)) instante = valor
      } catch { /* se conserva el último instante */ }
      sinTiempo = instante === null
      if (instante !== null && segundosBase !== null
        && (instanteBase === null || instante < instanteBase)) {
        segundosBase = ultimaEstimacion
        instanteBase = instante
      }

      try {
        const { hora, minuto, segundo, texto } = leerHora()
        if (![hora, minuto, segundo].every(Number.isInteger) || hora < 0 || hora > 23
          || minuto < 0 || minuto > 59 || segundo < 0 || segundo > 59
          || !/^\d{2}:\d{2}(?::\d{2})?(?: (?:AM|PM))?$/.test(texto)) {
          throw new Error("hora no válida")
        }
        segundosBase = hora * 3600 + minuto * 60 + segundo
        instanteBase = instante
        ultimaEstimacion = segundosBase
        return { texto, respaldo: false, segundosDia: segundosBase }
      } catch {
        if (segundosBase === null) return { texto: "XX:XX", respaldo: true, segundosDia: null }
        if (instante !== null && instanteBase !== null && instante >= instanteBase) {
          ultimaEstimacion = (segundosBase + Math.floor((instante - instanteBase) / 1000)) % 86400
        }
        const hora = Math.floor(ultimaEstimacion / 3600)
        const minuto = Math.floor(ultimaEstimacion / 60) % 60
        const segundo = ultimaEstimacion % 60
        const dos = (n: number) => String(n).padStart(2, "0")
        const horas = formato === "12h" ? (hora % 12 || 12) : hora
        const texto = `${dos(horas)}:${dos(minuto)}${mostrarSegundos ? `:${dos(segundo)}` : ""}`
          + (formato === "12h" ? (hora < 12 ? " AM" : " PM") : "")
        return { texto, respaldo: true, segundosDia: ultimaEstimacion }
      }
    },
  }
}
