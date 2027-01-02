import { cargarJsonCrudo, crearGuardadoJsonProgramado, rutaConfig } from "../../../servicios/almacenamiento/json.ts"
import { esHoraValida } from "../dominio/fechas.ts"
import { sanearAlCargar } from "./planificadorAlarmas.ts"
import { VERSION_RELOJ, type Alarma, type ArchivoReloj, type DiaSemana } from "./tipos.ts"

const RUTA_RELOJ = rutaConfig("reloj.json")
const ETIQUETA = "reloj"

function leerAlarma(valor: unknown): Alarma | null {
  if (typeof valor !== "object" || valor === null) return null
  const b = valor as Record<string, unknown>
  const id = typeof b.id === "string" && b.id !== "" ? b.id : null
  const hora = typeof b.hora === "string" && esHoraValida(b.hora) ? b.hora : null
  if (id === null || hora === null) return null
  const base = {
    id,
    hora,
    etiqueta: typeof b.etiqueta === "string" ? b.etiqueta : "",
    activa: b.activa !== false,
    sonido: typeof b.sonido === "string" && b.sonido !== "" ? b.sonido : undefined,
  }
  if (b.tipo === "semanal") {
    const dias = Array.isArray(b.dias)
      ? ([...new Set(b.dias.filter((d): d is DiaSemana => typeof d === "number" && Number.isInteger(d) && d >= 0 && d <= 6))].sort() as DiaSemana[])
      : []
    return { ...base, tipo: "semanal", dias }
  }
  const fecha = typeof b.fecha === "string" ? b.fecha : ""
  if (fecha === "") return null
  return { ...base, tipo: "puntual", fecha }
}

export function cargarAlarmas(ahoraMs: number): Alarma[] {
  const crudo = cargarJsonCrudo(RUTA_RELOJ, ETIQUETA)
  if (crudo === null || typeof crudo !== "object") return []
  const lista = (crudo as Record<string, unknown>).alarmas
  if (!Array.isArray(lista)) return []
  const leidas: Alarma[] = []
  for (const item of lista) {
    const alarma = leerAlarma(item)
    if (alarma) leidas.push(alarma)
  }
  // Las puntuales vencidas con AGS apagado se desactivan aquí, en silencio y antes de que nadie
  // pueda armar un temporizador con ellas.
  const { alarmas, desactivadas } = sanearAlCargar(leidas, ahoraMs)
  if (desactivadas.length > 0) {
    console.info(`[${ETIQUETA}] ${desactivadas.length} alarma(s) puntual(es) vencida(s) desactivada(s)`)
  }
  return alarmas
}

export function prepararGuardadoAlarmas(obtener: () => Alarma[]) {
  return crearGuardadoJsonProgramado(
    RUTA_RELOJ,
    ETIQUETA,
    600,
    (): ArchivoReloj => ({ version: VERSION_RELOJ, alarmas: obtener() }),
  )
}
