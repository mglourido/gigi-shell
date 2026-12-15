// servicios/fondos/ajustesFondo.ts
//
// Corrección de imagen y controles de vídeo de cada fondo (su ficha en Orion): las reglas, sin GTK
// ni disco, para que Node pueda probarlas.
//
// Rangos, pasos y neutros: `ags/config/ajustes-fondo.json`, el MISMO que lee
// `hypr/scripts/lib/ajustes_fondo.py` (quien los traduce a filtros de ffmpeg/mpv). Las dos
// normalizaciones tienen que coincidir: lo que aquí se guarda como «sin ajustes» allí no genera
// copia, y la firma de la miniatura y del acento cambia exactamente cuando cambia la imagen.

import fabrica from "../../config/ajustes-fondo.json" with { type: "json" }

export type DefinicionAjuste = { valor: number, min: number, max: number, paso: number }
export type GrupoAjustes = "imagen" | "video"
export type Ajustes = Record<string, number>

export const DEFINICIONES_FONDO = fabrica as Record<GrupoAjustes, Record<string, DefinicionAjuste>>

function decimales(paso: number): number {
  const texto = paso.toFixed(6).replace(/0+$/, "")
  return texto.includes(".") ? texto.split(".")[1].length : 0
}

/** Un valor acotado a rango y paso, como lo deja `ajustes_fondo.normalizar`. */
export function acotar(def: DefinicionAjuste, valor: number): number {
  const v = Math.min(def.max, Math.max(def.min, valor))
  return Number((def.min + Math.round((v - def.min) / def.paso) * def.paso).toFixed(decimales(def.paso)))
}

/** Solo lo que se aparta del neutro, acotado; clave desconocida o no numérica, fuera. `null` = nada. */
export function normalizarAjustes(grupo: GrupoAjustes, bruto: unknown): Ajustes | null {
  if (typeof bruto !== "object" || bruto === null) return null
  const salida: Ajustes = {}
  for (const [clave, def] of Object.entries(DEFINICIONES_FONDO[grupo])) {
    const v = (bruto as Record<string, unknown>)[clave]
    if (typeof v !== "number" || !Number.isFinite(v)) continue
    const a = acotar(def, v)
    if (a !== def.valor) salida[clave] = a
  }
  return Object.keys(salida).length > 0 ? salida : null
}

/** El valor que se ve en un control: el guardado o el neutro. */
export function valorDe(grupo: GrupoAjustes, ajustes: Ajustes | null | undefined, clave: string): number {
  return ajustes?.[clave] ?? DEFINICIONES_FONDO[grupo][clave].valor
}

/** Firma estable de una corrección de imagen ("" sin ella): entra en la clave de la miniatura y en
 * el sello del acento, porque los dos se calculan sobre la imagen ya ajustada. */
export function firmaImagen(ajustes: Ajustes | null | undefined): string {
  if (!ajustes) return ""
  return Object.keys(DEFINICIONES_FONDO.imagen)
    .filter((c) => c in ajustes)
    .map((c) => `${c}=${ajustes[c]}`)
    .join(",")
}
