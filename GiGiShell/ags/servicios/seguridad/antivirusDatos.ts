// servicios/seguridad/antivirusDatos.ts — lo que escribe gigishell-eventd (`eventd/src/cola.rs`)
// sobre el antivirus: lectura y presentación. Puro, sin GTK ni GLib.
//
// Los dos JSON se leen a la defensiva: una entrada que no se entienda se descarta sola, sin
// llevarse las demás ni la sección de Ajustes.

import tipos from "../../config/tipos-amenaza.json" with { type: "json" }

export type Pausa = "juego" | "bateria" | "ahorro"
export type Motivo = "error" | "limite" | "cifrado" | "tiempo" | "peso" | "disco" | "cancelado"
/** Por qué el monitor no consulta a VirusTotal ahora mismo. */
export type ProblemaVirustotal = "clave" | "cupo" | "red"
export type EstadoArbol = "hecho" | "actual" | "pendiente"

/** Una ruta. `rutaHex` son sus bytes, solo cuando no es UTF-8 y `ruta` no sirve para abrirla. */
export interface Ruta { ruta: string; rutaHex?: string }

export interface EnCurso extends Ruta {
  id: string
  carpeta: boolean
  /** Epoch en segundos; `null` si aún espera su turno. */
  inicio: number | null
  pausa: Pausa | null
  actual: string | null
  hechos: number
  total: number
  tam: number
  bytesHechos: number
  tanda: { n: number; de: number } | null
  /** Segundos que se calcula que dura entero; `null` sin medidas. */
  estimado: number | null
}

export interface Vivo {
  pid: number
  pausaAutomaticos: Pausa | null
  totalAutomaticos: number
  forzados: EnCurso[]
  automaticos: EnCurso[]
  virustotal: ProblemaVirustotal | null
}

export interface SinAnalizar extends Ruta {
  tam: number
  fecha: number
  motivo: Motivo
  /** Archivos de dentro que quedaron sin revisar, si el resto sí se analizó. */
  parcial: number | null
  reintentos: number
  estimado: number | null
}

export interface Amenaza extends Ruta {
  id: string
  /** Archivo exacto dentro del comprimido, si se sabe. */
  interno: string | null
  firma: string
  tam: number
  fecha: number
  ignorada: boolean
  resuelta: boolean
  carpeta: string | null
  /** Quién la detectó. Con VirusTotal, cuántos de sus motores y el SHA-256 para abrir el informe. */
  antivirus: "clamav" | "virustotal"
  detectan: number
  motores: number
  sha256: string | null
}

export interface Historial { sinAnalizar: SinAnalizar[]; amenazas: Amenaza[]; ignorados: Ruta[] }

export const HISTORIAL_VACIO: Historial = { sinAnalizar: [], amenazas: [], ignorados: [] }

const PAUSAS: readonly string[] = ["juego", "bateria", "ahorro"]
const PROBLEMAS: readonly string[] = ["clave", "cupo", "red"]
const MOTIVOS: readonly string[] = ["error", "limite", "cifrado", "tiempo", "peso", "disco", "cancelado"]

type Crudo = Record<string, any>

const numero = (v: unknown): number => typeof v === "number" && Number.isFinite(v) ? v : 0
const numeroONulo = (v: unknown): number | null => typeof v === "number" && Number.isFinite(v) ? v : null
const texto = (v: unknown): string | null => typeof v === "string" && v !== "" ? v : null
const pausa = (v: unknown): Pausa | null => PAUSAS.includes(v as string) ? v as Pausa : null

function objeto(contenido: string): Crudo | null {
  try {
    const v = JSON.parse(contenido)
    return v !== null && typeof v === "object" && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

function lista<T>(v: unknown, leer: (x: Crudo) => T | null): T[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((x) => {
    const leido = x !== null && typeof x === "object" ? leer(x) : null
    return leido === null ? [] : [leido]
  })
}

function ruta(x: Crudo): Ruta | null {
  if (texto(x.ruta) === null) return null
  return typeof x.rutaHex === "string" && /^([0-9a-f]{2})+$/i.test(x.rutaHex)
    ? { ruta: x.ruta, rutaHex: x.rutaHex }
    : { ruta: x.ruta }
}

function enCurso(x: Crudo): EnCurso | null {
  const r = ruta(x)
  if (!r || texto(x.id) === null) return null
  const n = numero(x.tanda?.n), de = numero(x.tanda?.de)
  return {
    ...r, id: x.id, carpeta: x.carpeta === true, inicio: numeroONulo(x.inicio), pausa: pausa(x.pausa),
    actual: texto(x.actual), hechos: numero(x.hechos), total: numero(x.total), tam: numero(x.tam),
    bytesHechos: numero(x.bytesHechos), tanda: n > 0 && de > 0 ? { n, de } : null, estimado: numeroONulo(x.estimado),
  }
}

export function leerVivo(contenido: string): Vivo | null {
  const v = objeto(contenido)
  if (!v || numero(v.pid) <= 0) return null
  return {
    pid: v.pid,
    pausaAutomaticos: pausa(v.pausaAutomaticos),
    totalAutomaticos: numero(v.totalAutomaticos),
    forzados: lista(v.forzados, enCurso),
    automaticos: lista(v.automaticos, enCurso),
    virustotal: PROBLEMAS.includes(v.virustotal) ? v.virustotal : null,
  }
}

export function leerHistorial(contenido: string): Historial {
  const v = objeto(contenido)
  if (!v) return HISTORIAL_VACIO
  return {
    sinAnalizar: lista(v.sinAnalizar, (x) => {
      const r = ruta(x)
      return r && {
        ...r, tam: numero(x.tam), fecha: numero(x.fecha), motivo: MOTIVOS.includes(x.motivo) ? x.motivo : "error",
        parcial: numeroONulo(x.parcial), reintentos: numero(x.reintentos), estimado: numeroONulo(x.estimado),
      }
    }),
    amenazas: lista(v.amenazas, (x) => {
      const r = ruta(x)
      return r && texto(x.id) !== null ? {
        ...r, id: x.id, interno: texto(x.interno), firma: texto(x.firma) ?? "?", tam: numero(x.tam), fecha: numero(x.fecha),
        ignorada: x.ignorada === true, resuelta: x.resuelta === true, carpeta: texto(x.carpeta?.ruta),
        // Lo anterior a VirusTotal no lo dice: fue ClamAV.
        antivirus: x.antivirus === "virustotal" ? "virustotal" as const : "clamav" as const,
        detectan: numero(x.detectan), motores: numero(x.motores),
        sha256: /^[0-9a-f]{64}$/.test(x.sha256) ? x.sha256 : null,
      } : null
    }),
    ignorados: lista(v.ignorados, ruta),
  }
}

/** Orden de `Path` en Rust: por componentes, no por la cadena entera («a/b» va antes que «a-b»). */
export function compararRutas(a: string, b: string): number {
  const x = a.split("/"), y = b.split("/")
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1
  }
  return x.length - y.length
}

/** Cómo va una ruta de dentro de una carpeta: eventd la recorre en orden, así que todo lo
 *  anterior al fichero actual ya ha pasado. «Hecho» NO es «limpio»: el resultado llega al final. */
export function estadoEnArbol(de: string, esCarpeta: boolean, actual: string | null): EstadoArbol {
  if (actual === null) return "pendiente"
  if (de === actual || (esCarpeta && actual.startsWith(de + "/"))) return "actual"
  return compararRutas(de, actual) < 0 ? "hecho" : "pendiente"
}

/** Segundos que faltan, o `null` si no hay con qué calcularlo o ya se ha pasado de lo previsto. */
export function segundosRestantes(f: EnCurso, ahora: number): number | null {
  if (f.estimado === null || f.inicio === null) return null
  const hecho = !f.carpeta && f.tanda ? (f.tanda.n - 1) / f.tanda.de : f.tam > 0 ? f.bytesHechos / f.tam : 0
  const quedan = hecho > 0 ? f.estimado * (1 - hecho) : f.estimado - (ahora - f.inicio)
  return quedan > 0 ? quedan : null
}

/** «0:14», «1:02:09». */
export function reloj(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos))
  const dos = (n: number) => String(n).padStart(2, "0")
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60
  return h > 0 ? `${h}:${dos(m)}:${dos(s % 60)}` : `${m}:${dos(s % 60)}`
}

/** Duración aproximada, para acompañar a un «~»: «40 s», «8 min», «2 h 10 min». */
export function duracionAproximada(segundos: number): string {
  if (segundos < 55) return `${Math.max(5, Math.ceil(segundos / 5) * 5)} s`
  const minutos = Math.max(1, Math.round(segundos / 60))
  if (minutos < 60) return `${minutos} min`
  const resto = minutos % 60
  return resto === 0 ? `${minutos / 60} h` : `${Math.floor(minutos / 60)} h ${resto} min`
}

// El primero que case manda: «Win.Trojan.CoinMiner» es un minero antes que un troyano, y «PUA»
// (programa no deseado) matiza a cualquier otro. La lista la comparte el aviso al lanzar
// (`hypr/scripts/amenazas.py`): los patrones tienen que valer en JS y en Python.
const TIPOS = tipos.map(([patron, nombre]) => [new RegExp(patron!, "i"), nombre!] as const)

/** «Troyano (Win.Trojan.Agent-1)», o la firma sola si no dice de qué tipo es. */
export function nombreAmenaza(firma: string): string {
  const tipo = TIPOS.find(([patron]) => patron.test(firma))?.[1]
  return tipo ? `${tipo} (${firma})` : firma
}
